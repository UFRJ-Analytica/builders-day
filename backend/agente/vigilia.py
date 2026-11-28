"""Motor de Vigília Proativa (Fluxos 2 e 3), Máquina de Estados e Guardião Determinístico da Jornada.

Princípio arquitetural (docs/fluxos-agenticos-mobilidade.md §7 e SPEC.md §4):
- O Guardião da Jornada é 100% código determinístico (SEM LLM), fail-closed:
  na dúvida ou após o embarque (`EMBARCADO`), suprime o aviso e registra o motivo auditável.
- Quando o Verificador Humano homologa um evento no Painel CCO (Incremento 01),
  o Motor de Vigília correlaciona passageiros afetados, aciona o Planejador excluindo a linha bloqueada
  (`linhas_evitadas`) e enfileira uma notificação proativa com rota alternativa e respostas rápidas (`quicks`).
"""
import datetime as dt
import json
import os
import threading
import time
import uuid
from typing import Any

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARQ_VIGILIAS_PADRAO = os.path.join(BACKEND_DIR, "data", "vigilias.json")
FUSO_RIO = dt.timezone(dt.timedelta(hours=-3))

ESTADOS_PERMITEM_ENVIO = {"PLANEJADA", "AGUARDANDO", "ONIBUS_PROXIMO", "PERDEU"}
ESTADOS_BLOQUEIAM_ENVIO = {"EMBARCADO", "CONCLUIDA", "CANCELADA", "EXPIRADA"}


def _iso_rio(epoch: float | None = None) -> str:
    d = dt.datetime.fromtimestamp(epoch, FUSO_RIO) if epoch is not None else dt.datetime.now(FUSO_RIO)
    return d.isoformat(timespec="seconds")


class GuardiaoJornada:
    """Guardião determinístico (sem LLM): confere estado, TTL, passagem física e anti-spam."""

    def __init__(self, cooldown_sec: float = 30.0):
        self.cooldown_sec = cooldown_sec
        self.suprimidas: list[dict[str, Any]] = []

    def validar_envio(
        self,
        vigilia: dict[str, Any],
        tipo_msg: str,
        chave_dedup: str = "",
        agora: float | None = None,
        onibus_ja_passou: bool = False,
        forcar_ignorar_cooldown: bool = False,
    ) -> tuple[bool, str]:
        now = agora if agora is not None else time.time()
        estado = vigilia.get("estado", "CANCELADA")

        # Regra 1: Estado da jornada permite envio?
        if estado in ESTADOS_BLOQUEIAM_ENVIO or estado not in ESTADOS_PERMITEM_ENVIO:
            motivo = f"STATUS_{estado}"
            self._registrar_supressao(vigilia, tipo_msg, motivo, now)
            return False, motivo

        # Regra 2: Vigília ainda está dentro do prazo (TTL)?
        ttl = vigilia.get("validade_ttl")
        if ttl is not None and now > float(ttl):
            vigilia["estado"] = "EXPIRADA"
            motivo = "VIGILIA_EXPIRADA"
            self._registrar_supressao(vigilia, tipo_msg, motivo, now)
            return False, motivo

        # Regra 3: Ônibus notificado já passou pelo ponto de embarque?
        if onibus_ja_passou and tipo_msg == "chegada":
            motivo = "ONIBUS_JA_PASSOU"
            self._registrar_supressao(vigilia, tipo_msg, motivo, now)
            return False, motivo

        # Regra 4: Deduplicação / Cooldown anti-spam
        if not forcar_ignorar_cooldown:
            ultimos = vigilia.get("_ultimos_envios") or {}
            chave = chave_dedup or tipo_msg
            ultimo_ts = ultimos.get(chave)
            if ultimo_ts is not None and (now - float(ultimo_ts)) < self.cooldown_sec:
                motivo = "COOLDOWN_ANTISPAM"
                self._registrar_supressao(vigilia, tipo_msg, motivo, now)
                return False, motivo

        return True, "AUTORIZADO"

    def registrar_envio(self, vigilia: dict[str, Any], chave_dedup: str, agora: float | None = None) -> None:
        now = agora if agora is not None else time.time()
        vigilia.setdefault("_ultimos_envios", {})[chave_dedup] = now

    def _registrar_supressao(self, vigilia: dict[str, Any], tipo_msg: str, motivo: str, now: float) -> None:
        self.suprimidas.append(
            {
                "timestamp": _iso_rio(now),
                "usuario_id": vigilia.get("usuario_id", ""),
                "id_vigilia": vigilia.get("id_vigilia", ""),
                "linha": vigilia.get("linha", ""),
                "tipo_msg": tipo_msg,
                "motivo_guardiao": motivo,
            }
        )
        # Mantém últimas 100 entradas em memória
        if len(self.suprimidas) > 100:
            self.suprimidas = self.suprimidas[-100:]


class MotorVigilia:
    """Orquestra vigílias ativas (com persistência em disco), disparo proativo (Fluxo 2) e mitigação (Fluxo 3)."""

    def __init__(self, planejador=None, guardiao: GuardiaoJornada | None = None, arq_vigilias: str | None = ARQ_VIGILIAS_PADRAO):
        self.plan = planejador
        self.guardiao = guardiao or GuardiaoJornada()
        self.arq_vigilias = arq_vigilias
        self._lock = threading.Lock()
        self.vigilias: dict[str, dict[str, Any]] = self._carrega()
        self.notificacoes: dict[str, list[dict[str, Any]]] = {}  # usuario_id -> fila pendente

    def _carrega(self) -> dict[str, dict[str, Any]]:
        if self.arq_vigilias and os.path.exists(self.arq_vigilias):
            try:
                with open(self.arq_vigilias, encoding="utf-8") as f:
                    dados = json.load(f)
                if isinstance(dados, dict):
                    for v in dados.values():
                        v.setdefault("_ultimos_envios", {})
                    return dados
            except (OSError, json.JSONDecodeError):
                pass
        return {}

    def _salva(self) -> None:
        if not self.arq_vigilias:
            return
        try:
            os.makedirs(os.path.dirname(self.arq_vigilias), exist_ok=True)
            serializavel = {uid: self._publica(v) for uid, v in self.vigilias.items()}
            with open(self.arq_vigilias, "w", encoding="utf-8") as f:
                json.dump(serializavel, f, ensure_ascii=False, indent=1)
        except OSError:
            pass

    def criar_vigilia(
        self,
        usuario_id: str,
        origem: dict[str, Any],
        destino: dict[str, Any],
        horario_partida: str | None = None,
        linha: str = "557",
        ponto_embarque: str = "",
        ttl_minutos: int = 90,
    ) -> dict[str, Any]:
        now = time.time()
        try:
            t_partida = dt.datetime.fromisoformat(horario_partida).timestamp() if horario_partida else now + 600
        except ValueError:
            t_partida = now + 600

        # T_disparo = partida - 15 min (Fluxo 2)
        t_disparo = max(now, t_partida - 15 * 60)
        vig = {
            "id_vigilia": f"vig-{uuid.uuid4().hex[:6]}",
            "usuario_id": usuario_id,
            "linha": str(linha),
            "origem": origem,
            "destino": destino,
            "ponto_embarque": ponto_embarque or origem.get("nome", "seu ponto"),
            "horario_partida": horario_partida or _iso_rio(t_partida),
            "t_disparo": t_disparo,
            "validade_ttl": max(t_partida, now) + ttl_minutos * 60,
            "estado": "AGUARDANDO",
            "ultimo_eta_min": None,
            "rota_alternativa_proposta": None,
            "criada_em": _iso_rio(now),
            "_ultimos_envios": {},
        }
        with self._lock:
            self.vigilias[usuario_id] = vig
            self._salva()
            return self._publica(vig)

    @staticmethod
    def _publica(vig: dict[str, Any]) -> dict[str, Any]:
        return {k: v for k, v in vig.items() if not k.startswith("_")}

    def obter_vigilia(self, usuario_id: str) -> dict[str, Any] | None:
        with self._lock:
            v = self.vigilias.get(usuario_id)
            return self._publica(v) if v else None

    def listar_vigilias(self) -> list[dict[str, Any]]:
        with self._lock:
            return [self._publica(v) for v in self.vigilias.values()]

    def _calcular_eta_info(self, vig: dict[str, Any]) -> tuple[int, str]:
        linha = vig["linha"]
        ponto = vig.get("ponto_embarque") or "seu ponto"
        if self.plan is not None:
            o, d = vig.get("origem") or {}, vig.get("destino") or {}
            if all(k in o for k in ("lat", "lon")) and all(k in d for k in ("lat", "lon")):
                try:
                    res = self.plan.planeja(o["lat"], o["lon"], d["lat"], d["lon"], linhas_preferidas=[linha], max_opcoes=2)
                    for op in res.get("opcoes", []):
                        for p in op.get("pernas", []):
                            if str(p["linha"]) == str(linha) and p.get("proximos_onibus"):
                                prox = p["proximos_onibus"][0]
                                mn = max(1, int(round(prox["em_min"])))
                                texto = (
                                    f"Seu ônibus da linha {linha} está chegando em {p['embarque_ponto']}: "
                                    f"previsão entre {max(1, mn - 1)} e {mn + 2} min. Hora de ir para o ponto!"
                                )
                                return mn, texto
                except Exception:
                    pass
        return 5, f"Seu ônibus da linha {linha} está se aproximando de {ponto}: previsão entre 4 e 7 min. Hora de ir para o ponto!"

    def _calcular_rota_alternativa(self, vig: dict[str, Any], linha_bloqueada: str) -> dict[str, Any]:
        if self.plan is not None:
            o, d = vig.get("origem") or {}, vig.get("destino") or {}
            if all(k in o for k in ("lat", "lon")) and all(k in d for k in ("lat", "lon")):
                try:
                    res = self.plan.planeja(
                        o["lat"], o["lon"], d["lat"], d["lon"],
                        linhas_evitadas={str(linha_bloqueada)},
                        max_opcoes=2,
                    )
                    if res.get("opcoes"):
                        op = res["opcoes"][0]
                        p0 = op["pernas"][0]
                        linhas_str = " + ".join(str(p["linha"]) for p in op["pernas"])
                        return {
                            "linha": str(p0["linha"]),
                            "linhas_resumo": linhas_str,
                            "ponto_embarque": p0["embarque_ponto"],
                            "duracao_min": op["duracao_min"],
                            "baldeacoes": op["baldeacoes"],
                            "resumo": (
                                f"Linha {linhas_str} saindo de {p0['embarque_ponto']} "
                                f"(viagem estimada em {op['duracao_min']:.0f} min)"
                            ),
                        }
                except Exception:
                    pass
        # Fallback determinístico amigável quando a vigília não tem coordenadas ou está em mock
        alt_linha = "550" if str(linha_bloqueada) == "557" else ("483" if str(linha_bloqueada) == "371" else "457")
        return {
            "linha": alt_linha,
            "linhas_resumo": alt_linha,
            "ponto_embarque": "ponto alternativo a ~200m",
            "duracao_min": 28,
            "baldeacoes": 0,
            "resumo": f"Linha {alt_linha} no ponto alternativo a ~200m (próximo ônibus em ~6 min)",
        }

    def executar_ciclo(self, usuario_id: str | None = None, forcar_agora: bool = False) -> list[dict[str, Any]]:
        """Fluxo 2: verifica vigílias prontas para notificação proativa de chegada e passa pelo Guardião."""
        now = time.time()
        enviadas = []
        with self._lock:
            alvos = [self.vigilias[usuario_id]] if (usuario_id and usuario_id in self.vigilias) else list(self.vigilias.values())
            for vig in alvos:
                if not forcar_agora and now < float(vig.get("t_disparo", now)):
                    continue
                eta_min, texto = self._calcular_eta_info(vig)
                eta_anterior = vig.get("ultimo_eta_min")
                piorou_no_caminho = eta_anterior is not None and (eta_min - int(eta_anterior)) >= 5
                chave = f"atraso_eta:{vig['linha']}" if piorou_no_caminho else f"chegada:{vig['linha']}"
                tipo_msg = "atraso_mid_route" if piorou_no_caminho else "chegada"
                ok, _ = self.guardiao.validar_envio(
                    vig, tipo_msg, chave_dedup=chave, agora=now, forcar_ignorar_cooldown=forcar_agora
                )
                if not ok:
                    continue
                vig["estado"] = "ONIBUS_PROXIMO"
                vig["ultimo_eta_min"] = eta_min
                if piorou_no_caminho:
                    delta = eta_min - int(eta_anterior)
                    texto = (
                        f"⏱️ Atualização no caminho: a linha {vig['linha']} atrasou cerca de +{delta} min "
                        f"(nova previsão: entre {max(1, eta_min - 1)} e {eta_min + 2} min em {vig['ponto_embarque']})."
                    )
                notif = {
                    "id": f"ntf-{uuid.uuid4().hex[:6]}",
                    "tipo": "atualizacao_atraso" if piorou_no_caminho else "previsao_chegada",
                    "texto": texto,
                    "quicks": [
                        {"tag": "vigilia:peguei", "label": "Já peguei"},
                        {"tag": "vigilia:parar", "label": "Não vou mais"},
                    ],
                    "criada_em": _iso_rio(now),
                }
                self.notificacoes.setdefault(vig["usuario_id"], []).append(notif)
                self.guardiao.registrar_envio(vig, chave, now)
                enviadas.append({"usuario_id": vig["usuario_id"], "notificacao": notif})
            if enviadas:
                self._salva()
        return enviadas

    def processar_evento_homologado(self, decisao: dict[str, Any]) -> list[dict[str, Any]]:
        """Fluxo 3: recebe evento homologado pelo Verificador Humano, calcula rota alternativa e notifica afetados."""
        if not decisao.get("homologado_para_aviso"):
            return []
        servico = str(decisao.get("servico", ""))
        texto_cco = (decisao.get("texto_final") or decisao.get("texto_sugerido") or "").strip()
        if not servico or not texto_cco:
            return []

        now = time.time()
        disparadas = []
        with self._lock:
            for vig in self.vigilias.values():
                if str(vig.get("linha")) != servico:
                    continue
                chave = f"evento:{decisao.get('id_evento', servico)}"
                ok, _ = self.guardiao.validar_envio(vig, "evento_bloqueante", chave_dedup=chave, agora=now)
                if not ok:
                    continue
                alt = self._calcular_rota_alternativa(vig, servico)
                vig["rota_alternativa_proposta"] = alt
                texto_msg = (
                    f"⚠️ Alerta homologado pelo CCO: {texto_cco}\n\n"
                    f"Rota alternativa sugerida: {alt['resumo']}.\n"
                    f"Deseja trocar sua vigília para essa opção?"
                )
                notif = {
                    "id": f"ntf-{uuid.uuid4().hex[:6]}",
                    "tipo": "evento_rota_alternativa",
                    "id_evento": decisao.get("id_evento"),
                    "texto": texto_msg,
                    "rota_alternativa": alt,
                    "quicks": [
                        {"tag": "vigilia:mudar_rota", "label": f"Mudar para {alt['linha']}"},
                        {"tag": "vigilia:manter", "label": f"Manter {servico}"},
                        {"tag": "vigilia:peguei", "label": "Já peguei"},
                    ],
                    "criada_em": _iso_rio(now),
                }
                self.notificacoes.setdefault(vig["usuario_id"], []).append(notif)
                self.guardiao.registrar_envio(vig, chave, now)
                disparadas.append({"usuario_id": vig["usuario_id"], "notificacao": notif})
            if disparadas:
                self._salva()
        return disparadas

    def aplicar_acao_usuario(self, usuario_id: str, acao: str) -> dict[str, Any]:
        """Processa clique do passageiro (Já peguei / Mudar de rota / Manter / Parar)."""
        acao = (acao or "").replace("vigilia:", "").strip().lower()
        with self._lock:
            vig = self.vigilias.get(usuario_id)
            if not vig:
                return {"ok": False, "resposta": "Você não tem nenhuma vigília ativa no momento."}

            if acao == "peguei":
                vig["estado"] = "EMBARCADO"
                self._salva()
                return {
                    "ok": True,
                    "estado": vig["estado"],
                    "resposta": "Boa viagem! Marquei como EMBARCADO e parei os avisos para este trajeto.",
                    "vigilia": self._publica(vig),
                }
            if acao == "mudar_rota":
                alt = vig.get("rota_alternativa_proposta")
                if not alt:
                    return {"ok": False, "estado": vig["estado"], "resposta": "Não há rota alternativa pendente para trocar."}
                vig["linha"] = str(alt["linha"])
                vig["ponto_embarque"] = alt.get("ponto_embarque", vig["ponto_embarque"])
                vig["rota_alternativa_proposta"] = None
                vig["estado"] = "AGUARDANDO"
                self._salva()
                return {
                    "ok": True,
                    "estado": vig["estado"],
                    "resposta": f"Combinado! Atualizei sua vigília para a linha {vig['linha']} ({vig['ponto_embarque']}). Continuo acompanhando para você.",
                    "vigilia": self._publica(vig),
                }
            if acao == "manter":
                vig["rota_alternativa_proposta"] = None
                self._salva()
                return {
                    "ok": True,
                    "estado": vig["estado"],
                    "resposta": f"Certo, mantive o acompanhamento na linha {vig['linha']}. Te aviso se houver nova mudança.",
                    "vigilia": self._publica(vig),
                }
            if acao in ("parar", "cancelar"):
                vig["estado"] = "CANCELADA"
                self._salva()
                return {
                    "ok": True,
                    "estado": vig["estado"],
                    "resposta": "Parei de acompanhar esta viagem. Se precisar de outro ônibus, é só chamar!",
                    "vigilia": self._publica(vig),
                }
            return {"ok": False, "estado": vig["estado"], "resposta": f"Ação não reconhecida: {acao}"}

    def consumir_notificacoes(self, usuario_id: str) -> dict[str, Any]:
        with self._lock:
            pendentes = self.notificacoes.pop(usuario_id, [])
            vig = self.vigilias.get(usuario_id)
            suprimidas_u = [s for s in self.guardiao.suprimidas if s["usuario_id"] == usuario_id][-10:]
            return {
                "notificacoes": pendentes,
                "vigilia": self._publica(vig) if vig else None,
                "suprimidas_guardiao": suprimidas_u,
            }
