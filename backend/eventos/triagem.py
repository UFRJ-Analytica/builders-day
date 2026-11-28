"""Serviço de Eventos Operacionais (Nível 2) e Agente de Triagem com Verificador Humano (Nível 3).

Combina:
- Candidatos a eventos detectados deterministicamente (GPS vs GTFS, bundle do mapa + candidatos dos 5 tipos SMTR)
- Pré-avaliação analítica parametrizada por `backend/config/parametros_eventos.json`
- Agente de Triagem (Modelo B — LLM via OpenRouter, distinto do detector por regras) para avaliar e sugerir texto
- Fila de decisão do Verificador Humano (`aceitou`, `ajustou`, `rejeitou`) com persistência em `entregas/decisoes.csv`
  no formato oficial de `referencias/modelo-decisoes.csv`.
"""
import csv
import datetime as dt
import json
import os
import re
import threading
import uuid
from typing import Any

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAIZ_DIR = os.path.dirname(BACKEND_DIR)
ARQ_PARAMS = os.path.join(BACKEND_DIR, "config", "parametros_eventos.json")
ARQ_DECISOES_PADRAO = os.path.join(RAIZ_DIR, "entregas", "decisoes.csv")

COLUNAS_DECISOES = [
    "id_evento",
    "avaliado_em",
    "modelo_triagem",
    "confianca_triagem",
    "recomendacao",
    "texto_sugerido",
    "justificativa",
    "decisao_humana",
    "operador",
    "decidido_em",
    "texto_final",
]

TIPOS_VALIDOS = ("comboio", "buraco", "desvio", "atraso", "viagem_nao_saiu")
DECISOES_VALIDAS = ("aceitou", "rejeitou", "ajustou")

PROMPT_TRIAGEM = """Você é o Agente de Triagem Operacional (Nível 3) da SMTR do Rio de Janeiro.
Um detector determinístico baseado em regras de GPS/GTFS gerou um candidato a evento operacional.
Seu papel é revisar esse candidato com senso crítico (você é um modelo avaliador independente do detector) e decidir:
1. Se vale avisar os passageiros (`avisar`) ou manter apenas para fiscalização interna do CCO (`nao_avisar`).
2. Qual a confiança calibrada da triagem (0.40 a 0.98).
3. Uma justificativa curta e técnica (1 a 2 frases).
4. Se `avisar`, um texto claro, curto e honesto em português do Brasil para o passageiro (sem inventar números que não estejam na evidência). Se `nao_avisar`, `texto_sugerido` deve ser string vazia "".

Regras da política SMTR:
- Comboio isolado normalmente é `nao_avisar` (não reduz espera do passageiro, interesse interno CCO).
- Buraco de intervalo, desvio de itinerário, atraso severo e viagem que não saiu afetam diretamente o passageiro: recomende `avisar` se a confiança e a evidência sustentarem.
- Evento não é fato confirmado pela SMTR: quando a confiança for média (< 0.80), use linguagem cuidadosa ("possível atraso", "intervalo acima do normal").

Responda EXCLUSIVAMENTE um objeto JSON válido com as chaves:
{"recomendacao": "avisar" | "nao_avisar", "confianca_triagem": 0.0, "texto_sugerido": "...", "justificativa": "..."}
"""


def _iso_utc(epoch: float | None = None) -> str:
    d = dt.datetime.fromtimestamp(epoch, dt.timezone.utc) if epoch is not None else dt.datetime.now(dt.timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%SZ")


def _carregar_parametros(path: str = ARQ_PARAMS) -> dict[str, Any]:
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return {}


def _extrair_json(texto: str) -> dict[str, Any] | None:
    texto = (texto or "").strip()
    if not texto:
        return None
    try:
        return json.loads(texto)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", texto, flags=re.DOTALL)
        if not m:
            return None
        try:
            return json.loads(m.group(0))
        except json.JSONDecodeError:
            return None


class ServicoTriagem:
    """Gerencia eventos candidatos, triagem (regras + Modelo B LLM) e decisões humanas auditáveis."""

    def __init__(
        self,
        eventos_brutos: list[dict[str, Any]] | None = None,
        meta: dict[str, Any] | None = None,
        arq_decisoes: str = ARQ_DECISOES_PADRAO,
        arq_params: str = ARQ_PARAMS,
        incluir_exemplos_5_tipos: bool = True,
    ):
        self._lock = threading.Lock()
        self.params = _carregar_parametros(arq_params)
        self.arq_decisoes = arq_decisoes
        self.meta = meta or {"t0": int(dt.datetime(2026, 11, 21, 13, 0, tzinfo=dt.timezone.utc).timestamp())}
        self.itens: dict[str, dict[str, Any]] = {}
        self.ordem: list[str] = []

        self._carregar_eventos_iniciais(eventos_brutos or [], incluir_exemplos_5_tipos)
        self._carregar_decisoes_existentes()

    def _confianca_detector(self, tipo: str, ev: dict[str, Any]) -> float:
        cfg = self.params.get(tipo, {})
        base = float(cfg.get("confianca", {}).get("base", 0.80))
        if tipo == "buraco":
            med = max(float(ev.get("mediana_min") or 10.0), 1.0)
            ratio = float(ev.get("intervalo_min") or 20.0) / med
            psi = 1.0 if ratio >= 3.0 else (0.90 if ratio >= 2.5 else 0.82)
            return round(min(0.96, max(0.45, base * psi + 0.08)), 2)
        if tipo == "comboio":
            interv = float(ev.get("intervalo_min") or 1.0)
            psi = 1.0 if interv <= 0.7 else 0.90
            return round(min(0.95, max(0.45, base * psi)), 2)
        return round(min(0.95, max(0.50, float(ev.get("confianca") or base))), 2)

    def _pre_avaliar(self, item: dict[str, Any]) -> None:
        """Pré-avaliação analítica rápida (regras SMTR de parametros_eventos.json)."""
        tipo = item["tipo"]
        servico = item["servico"]
        ponto = item.get("ponto_nome") or item.get("stop_id") or "trecho principal"
        conf_det = float(item["confianca_detector"])
        cfg = self.params.get(tipo, {})
        politica = cfg.get("politica_envio_publico", "nao_avisar")
        min_conf = float(cfg.get("min_confianca_avisar", 0.70))

        conf_triagem = round(min(0.98, max(0.40, conf_det * 0.96)), 2)
        if politica == "avisar" and conf_triagem >= min_conf:
            recomendacao = "avisar"
            if tipo == "buraco":
                texto = f"Linha {servico} com intervalo acima do normal em {ponto}. Maior tempo de espera previsto."
                just = f"Intervalo excede o dobro da mediana (conf={conf_triagem:.2f} >= {min_conf:.2f}; política SMTR: avisar)."
            elif tipo == "desvio":
                texto = f"Linha {servico} com possível desvio temporário próximo a {ponto}. Alguns pontos podem não ser atendidos."
                just = f"Afastamento persistente acima de 100 m do traçado GTFS (conf={conf_triagem:.2f} >= {min_conf:.2f})."
            elif tipo == "atraso":
                texto = f"Linha {servico} enfrenta retenção severa próximo a {ponto}. Tempo de viagem estendido."
                just = f"Velocidade abaixo de 3 km/h por mais de 7 min no corredor (conf={conf_triagem:.2f} >= {min_conf:.2f})."
            elif tipo == "viagem_nao_saiu":
                texto = f"Linha {servico} com atraso nas partidas do terminal ({ponto}). Regularização em andamento."
                just = f"Janela sem despacho no terminal excede 2x o intervalo programado (conf={conf_triagem:.2f} >= {min_conf:.2f})."
            else:
                texto = f"Linha {servico} com alteração operacional próxima a {ponto}."
                just = f"Evento {tipo} com confiança {conf_triagem:.2f} acima do limiar."
        else:
            recomendacao = "nao_avisar"
            texto = ""
            if politica == "nao_avisar":
                just = f"Política SMTR padrão para {tipo}: ocorrência de supervisão interna do CCO (não altera espera imediata)."
            else:
                just = f"Confiança {conf_triagem:.2f} abaixo do limiar mínimo ({min_conf:.2f}) para aviso ao público."

        item.update(
            {
                "avaliado_em": _iso_utc(),
                "modelo_triagem": "regras-smtr-v1",
                "confianca_triagem": conf_triagem,
                "recomendacao": recomendacao,
                "texto_sugerido": texto,
                "justificativa": just,
            }
        )

    def _registrar_item(self, item: dict[str, Any], no_topo: bool = False) -> dict[str, Any]:
        self._pre_avaliar(item)
        item.setdefault("origem_deteccao", "historico")
        item.setdefault("decisao_humana", None)
        item.setdefault("operador", "")
        item.setdefault("decidido_em", "")
        item.setdefault("texto_final", item["texto_sugerido"])
        item.setdefault("homologado_para_aviso", False)
        eid = item["id_evento"]
        self.itens[eid] = item
        if eid not in self.ordem:
            if no_topo:
                self.ordem.insert(0, eid)
            else:
                self.ordem.append(eid)
        return item

    def registrar_candidato_vivo(self, item: dict[str, Any]) -> dict[str, Any]:
        """Registra um evento detectado agora pelo DetectorContinuo no topo da Fila CCO."""
        item["origem_deteccao"] = "ao_vivo"
        with self._lock:
            return dict(self._registrar_item(item, no_topo=True))

    def _carregar_eventos_iniciais(self, eventos_brutos: list[dict[str, Any]], incluir_exemplos: bool) -> None:
        t0 = int(self.meta.get("t0", 0))

        # Candidatos representativos dos 3 tipos adicionais da SMTR (desvio, atraso, viagem_nao_saiu)
        # para garantir visibilidade completa dos 5 tipos no painel CCO.
        if incluir_exemplos:
            exemplos = [
                {
                    "id_evento": "ev-desvio-557",
                    "detectado_em": _iso_utc(t0 + 1860),
                    "tipo": "desvio",
                    "servico": "557",
                    "destino": "Copacabana",
                    "stop_id": "1014O00094C0",
                    "ponto_nome": "Av. Nossa Sra. de Copacabana (Posto 4)",
                    "lon": -43.1865,
                    "lat": -22.9718,
                    "t": 1860,
                    "descricao": "Veículo fora do traçado oficial GTFS há 167s (afastamento máx. 223 m)",
                    "evidencia": "gps: 6 pings consecutivos de C30117 fora do shape | afastamento=223m (limiar>100m); duracao=167s",
                    "confianca_detector": 0.84,
                },
                {
                    "id_evento": "ev-atraso-371",
                    "detectado_em": _iso_utc(t0 + 2100),
                    "tipo": "atraso",
                    "servico": "371",
                    "destino": "Praça Tiradentes",
                    "stop_id": "2041O00120C0",
                    "ponto_nome": "Rua Cândido Benício (Praça Seca)",
                    "lon": -43.3526,
                    "lat": -22.8975,
                    "t": 2100,
                    "descricao": "Retenção severa no corredor por 9 min (velocidade média 1.8 km/h)",
                    "evidencia": "gps: SA-00412 retido há 540s | vel=1.8km/h (limiar<3.0km/h); fator_nominal=1.7x",
                    "confianca_detector": 0.80,
                },
                {
                    "id_evento": "ev-nao-saiu-483",
                    "detectado_em": _iso_utc(t0 + 2400),
                    "tipo": "viagem_nao_saiu",
                    "servico": "483",
                    "destino": "General Osório",
                    "stop_id": "3011O00001C0",
                    "ponto_nome": "Terminal Penha (Ponto Regulador)",
                    "lon": -43.2772,
                    "lat": -22.8424,
                    "t": 2400,
                    "descricao": "Sem saída registrada no terminal há 25 min (2.5x intervalo programado)",
                    "evidencia": "gps: veículo C30074 parado a 180m do terminal | retencao=25min; h_plan=10min (limiar=2.5x)",
                    "confianca_detector": 0.82,
                },
            ]
            for ex in exemplos:
                self._registrar_item(ex)

        # Ingerir eventos do bundle.json.gz (comboio e buraco)
        for idx, ev in enumerate(eventos_brutos, start=1):
            tipo = ev.get("tipo", "buraco")
            if tipo not in TIPOS_VALIDOS:
                continue
            eid = f"ev-{tipo[:3]}-{ev.get('servico', '0')}-{idx:03d}"
            interv = float(ev.get("intervalo_min") or 0.0)
            med = float(ev.get("mediana_min") or 0.0)
            t_rel = int(ev.get("t") or 0)
            evidencia = (
                f"chegadas observadas em {ev.get('ponto_nome') or ev.get('ponto')}: "
                f"intervalo={interv:.1f}min; mediana={med:.1f}min"
            )
            desc = (
                f"Intervalo de {interv:.1f} min (mediana {med:.1f} min)"
                if tipo == "buraco"
                else f"Dois veículos com intervalo de {interv:.1f} min no mesmo ponto"
            )
            self._registrar_item(
                {
                    "id_evento": eid,
                    "detectado_em": _iso_utc(t0 + t_rel),
                    "tipo": tipo,
                    "servico": str(ev.get("servico", "")),
                    "destino": ev.get("destino", ""),
                    "stop_id": ev.get("ponto", ""),
                    "ponto_nome": ev.get("ponto_nome") or ev.get("ponto", ""),
                    "lon": float(ev.get("lon") or 0.0),
                    "lat": float(ev.get("lat") or 0.0),
                    "t": t_rel,
                    "intervalo_min": interv,
                    "mediana_min": med,
                    "descricao": desc,
                    "evidencia": evidencia,
                    "confianca_detector": self._confianca_detector(tipo, ev),
                }
            )

    def _carregar_decisoes_existentes(self) -> None:
        if not os.path.exists(self.arq_decisoes):
            return
        try:
            with open(self.arq_decisoes, encoding="utf-8", newline="") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    eid = (row.get("id_evento") or "").strip()
                    if eid not in self.itens:
                        continue
                    item = self.itens[eid]
                    dec = (row.get("decisao_humana") or "").strip()
                    if dec not in DECISOES_VALIDAS:
                        continue
                    item["avaliado_em"] = row.get("avaliado_em") or item["avaliado_em"]
                    item["modelo_triagem"] = row.get("modelo_triagem") or item["modelo_triagem"]
                    try:
                        item["confianca_triagem"] = float(row.get("confianca_triagem") or item["confianca_triagem"])
                    except ValueError:
                        pass
                    item["recomendacao"] = row.get("recomendacao") or item["recomendacao"]
                    item["texto_sugerido"] = row.get("texto_sugerido") or item["texto_sugerido"]
                    item["justificativa"] = row.get("justificativa") or item["justificativa"]
                    item["decisao_humana"] = dec
                    item["operador"] = row.get("operador") or ""
                    item["decidido_em"] = row.get("decidido_em") or ""
                    item["texto_final"] = row.get("texto_final") or ""
                    item["homologado_para_aviso"] = self._eh_homologado(item)
        except OSError:
            pass

    @staticmethod
    def _eh_homologado(item: dict[str, Any]) -> bool:
        dec = item.get("decisao_humana")
        rec = item.get("recomendacao")
        texto = (item.get("texto_final") or "").strip()
        if dec == "aceitou":
            return rec == "avisar"
        if dec == "ajustou":
            return bool(texto)
        if dec == "rejeitou":
            return rec == "nao_avisar" and bool(texto)
        return False

    def _salvar_csv(self) -> None:
        os.makedirs(os.path.dirname(self.arq_decisoes), exist_ok=True)
        decididos = [self.itens[eid] for eid in self.ordem if self.itens[eid].get("decisao_humana")]
        with open(self.arq_decisoes, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=COLUNAS_DECISOES)
            writer.writeheader()
            for item in decididos:
                writer.writerow({k: item.get(k, "") for k in COLUNAS_DECISOES})

    def listar(self, status: str | None = None, tipo: str | None = None, servico: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            out = []
            for eid in self.ordem:
                it = self.itens[eid]
                if status == "pendentes" and it["decisao_humana"] is not None:
                    continue
                if status == "decididos" and it["decisao_humana"] is None:
                    continue
                if status == "homologados" and not it["homologado_para_aviso"]:
                    continue
                if tipo and tipo != "todos" and it["tipo"] != tipo:
                    continue
                if servico and it["servico"] != str(servico):
                    continue
                out.append(dict(it))
            return out

    def eventos_homologados(self, servicos: list[str] | set[str] | None = None) -> list[dict[str, Any]]:
        """Retorna eventos homologados pelo Verificador Humano para aviso aos passageiros."""
        filtro = {str(s) for s in servicos} if servicos else None
        with self._lock:
            return [
                dict(self.itens[eid])
                for eid in self.ordem
                if self.itens[eid]["homologado_para_aviso"]
                and (filtro is None or self.itens[eid]["servico"] in filtro)
            ]

    def metricas(self) -> dict[str, Any]:
        with self._lock:
            todos = [self.itens[eid] for eid in self.ordem]
            decididos = [it for it in todos if it["decisao_humana"] is not None]
            aceitos = sum(1 for it in decididos if it["decisao_humana"] == "aceitou")
            ajustados = sum(1 for it in decididos if it["decisao_humana"] == "ajustou")
            rejeitados = sum(1 for it in decididos if it["decisao_humana"] == "rejeitou")
            homologados = sum(1 for it in todos if it["homologado_para_aviso"])
            ao_vivo = sum(1 for it in todos if it.get("origem_deteccao") == "ao_vivo")
            taxa = round((aceitos / len(decididos)) * 100.0, 1) if decididos else None
            return {
                "total": len(todos),
                "pendentes": len(todos) - len(decididos),
                "decididos": len(decididos),
                "aceitos": aceitos,
                "ajustados": ajustados,
                "rejeitados": rejeitados,
                "homologados_avisar": homologados,
                "detectados_ao_vivo": ao_vivo,
                "taxa_concordancia_pct": taxa,
                "meta_concordancia_pct": 85.0,
            }

    def avaliar_com_llm(self, id_evento: str, llm=None) -> dict[str, Any]:
        """Aciona o Agente de Triagem (Modelo B via OpenRouter) para reavaliar um candidato."""
        with self._lock:
            if id_evento not in self.itens:
                raise KeyError(f"Evento não encontrado: {id_evento}")
            snapshot = dict(self.itens[id_evento])

        if llm is None:
            from agente.llm import ClienteLLM
            llm = ClienteLLM()

        resumo = {
            "id_evento": snapshot["id_evento"],
            "tipo": snapshot["tipo"],
            "servico": snapshot["servico"],
            "destino": snapshot.get("destino", ""),
            "ponto": snapshot.get("ponto_nome", ""),
            "descricao": snapshot.get("descricao", ""),
            "evidencia": snapshot.get("evidencia", ""),
            "confianca_detector": snapshot.get("confianca_detector", 0.8),
        }
        resp = llm.chat(
            [
                {"role": "system", "content": PROMPT_TRIAGEM},
                {"role": "user", "content": f"Avalie este candidato a evento:\n{json.dumps(resumo, ensure_ascii=False)}"},
            ],
            temperatura=0.2,
            max_tokens=400,
        )
        dados = _extrair_json(resp.texto)
        if not dados:
            raise ValueError("Modelo de triagem não retornou JSON válido")

        rec = dados.get("recomendacao")
        if rec not in ("avisar", "nao_avisar"):
            rec = snapshot["recomendacao"]
        conf = round(min(0.98, max(0.40, float(dados.get("confianca_triagem", snapshot["confianca_triagem"])))), 2)
        texto = str(dados.get("texto_sugerido") or "").strip() if rec == "avisar" else ""
        just = str(dados.get("justificativa") or snapshot["justificativa"]).strip()

        with self._lock:
            item = self.itens[id_evento]
            item["avaliado_em"] = _iso_utc()
            item["modelo_triagem"] = getattr(llm, "modelo", "llm-triagem")
            item["confianca_triagem"] = conf
            item["recomendacao"] = rec
            item["texto_sugerido"] = texto
            item["justificativa"] = just
            if item["decisao_humana"] is None:
                item["texto_final"] = texto
            return dict(item)

    def decidir(
        self,
        id_evento: str,
        decisao_humana: str,
        operador: str,
        texto_final: str | None = None,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        """Registra a decisão soberana do Verificador Humano e persiste em entregas/decisoes.csv."""
        if decisao_humana not in DECISOES_VALIDAS:
            raise ValueError(f"decisao_humana inválida: {decisao_humana} (use {DECISOES_VALIDAS})")
        operador = (operador or "Operador CCO").strip()

        with self._lock:
            if id_evento not in self.itens:
                raise KeyError(f"Evento não encontrado: {id_evento}")
            item = self.itens[id_evento]
            item["decisao_humana"] = decisao_humana
            item["operador"] = operador
            item["decidido_em"] = _iso_utc()

            if decisao_humana == "aceitou":
                item["texto_final"] = item["texto_sugerido"] if item["recomendacao"] == "avisar" else ""
            elif decisao_humana == "ajustou":
                item["texto_final"] = (texto_final if texto_final is not None else item["texto_sugerido"]).strip()
            else:  # rejeitou
                item["texto_final"] = (texto_final or "").strip() if item["recomendacao"] == "nao_avisar" else ""

            item["homologado_para_aviso"] = self._eh_homologado(item)
            self._salvar_csv()
            copia = dict(item)

        return copia, self.metricas()

    def simular_evento(
        self,
        tipo: str = "desvio",
        servico: str = "557",
        destino: str = "Copacabana",
        ponto_nome: str = "Av. Nossa Sra. de Copacabana",
        descricao: str = "",
        lon: float = -43.1865,
        lat: float = -22.9718,
    ) -> dict[str, Any]:
        """Injeta um candidato realista de evento operacional para demonstração ao vivo no painel CCO."""
        if tipo not in TIPOS_VALIDOS:
            raise ValueError(f"Tipo inválido: {tipo}")
        eid = f"ev-sim-{tipo[:3]}-{servico}-{uuid.uuid4().hex[:4]}"
        desc_final = descricao.strip() or f"Evento simulado ({tipo}) na linha {servico} próximo a {ponto_nome}"
        evidencia = f"gps ao vivo: detecção {tipo} na linha {servico} em {ponto_nome} (simulação controlada)"
        item = {
            "id_evento": eid,
            "detectado_em": _iso_utc(),
            "tipo": tipo,
            "servico": str(servico),
            "destino": destino,
            "stop_id": f"SIM-{servico}",
            "ponto_nome": ponto_nome,
            "lon": lon,
            "lat": lat,
            "t": 1800,
            "descricao": desc_final,
            "evidencia": evidencia,
            "confianca_detector": 0.85,
        }
        with self._lock:
            return dict(self._registrar_item(item, no_topo=True))
