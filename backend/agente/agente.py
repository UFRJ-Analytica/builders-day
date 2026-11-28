"""Agente conversacional (M4): colhe origem, destino, horários e preferências e responde com
os próximos ônibus e as linhas possíveis, chamando o modelo de chegada e a busca de rotas como ferramentas.

Cada usuário tem histórico de conversa, perfil (preferências) e pedidos registrados,
guardados em backend/data/usuarios.json (decisão D4: os dados nascem durante o uso).
"""
import datetime as dt, json, os, threading

from .llm import ClienteLLM, executa_com_ferramentas
from previsao.config import BACKEND
from previsao.geocodificacao import geocodifica

FUSO_RIO = dt.timezone(dt.timedelta(hours=-3))
ARQ_USUARIOS = os.path.join(BACKEND, "data", "usuarios.json")
MAX_HISTORICO = 30

PROMPT = """Você é o assistente de mobilidade do Rio de Janeiro, conversando com um passageiro de ônibus por mensagem (estilo WhatsApp).
Fale português do Brasil, com mensagens curtas e diretas, sem markdown pesado.

Seu trabalho:
1. Descobrir a origem (A) e o destino (B). A origem padrão é a localização atual do usuário (ou a casa salva no perfil), se vier no contexto.
   O destino é um endereço digitado: use a ferramenta geocodificar_endereco e confirme o lugar quando houver dúvida.
2. Descobrir OBRIGATORIAMENTE quando ele quer sair (ex.: agora, às 14h30, ou amanhã às 9h).
   NUNCA assuma que a viagem é "para agora" nem chute um horário se o passageiro não informou: pergunte primeiro qual horário de partida ele deseja antes de planejar ou registrar a vigília.
3. Depois de ter origem, destino e horário confirmados pelo passageiro, chamar planejar_viagem para cada horário e consultar_eventos_ativos para as linhas sugeridas.
   Responder: linha, ponto de embarque, quando passa o próximo ônibus, se precisa trocar de ônibus, a caminhada,
   eventuais alertas/eventos ativos na linha e a hora prevista de chegada ao destino.
4. Guardar preferências (linhas preferidas ou evitadas, caminhada máxima, canal WhatsApp ou só app) com salvar_preferencias,
   e registrar pedidos/vigílias com registrar_pedido (informando a linha escolhida para ativar a vigília proativa).
5. Se o usuário disser que já embarcou, quer mudar de rota ou quer parar os avisos, chame atualizar_status_vigilia.

Regras:
- NUNCA assuma o horário de partida: se o usuário não disse quando quer sair, pergunte antes de chamar planejar_viagem.
- Nunca invente horários, linhas ou pontos: use só o que as ferramentas devolverem.
- Se houver evento homologado pelo CCO na linha, avise claramente citando o alerta e destaque alternativas sem evento.
- Se o evento ainda for candidato (não homologado), use linguagem cuidadosa ("possível atraso/intervalo acima do normal").
- Diga de onde vem a espera: "ao vivo" (GPS do ônibus) ou "pelo intervalo programado" (estimativa).
- Se a precisão vier "baixa", avise que a previsão é menos precisa por estar a mais de 20 minutos.
- Horários sempre no fuso do Rio de Janeiro (UTC-3), no formato 14h35.
"""

FERRAMENTAS = [
    {"type": "function", "function": {
        "name": "geocodificar_endereco",
        "description": "Converte um endereço ou lugar do Rio de Janeiro em latitude e longitude.",
        "parameters": {"type": "object", "properties": {"endereco": {"type": "string"}}, "required": ["endereco"]}}},
    {"type": "function", "function": {
        "name": "planejar_viagem",
        "description": "Lista as melhores opções de ônibus de A até B (diretas e com uma baldeação), com os próximos ônibus no ponto de embarque, eventos ativos e a hora prevista de chegada.",
        "parameters": {"type": "object", "properties": {
            "lat_origem": {"type": "number"}, "lon_origem": {"type": "number"},
            "lat_destino": {"type": "number"}, "lon_destino": {"type": "number"},
            "horario_partida": {"type": "string", "description": "ISO 8601 no fuso do Rio, ex. 2026-11-29T09:00:00-03:00. Omitir para agora."},
            "linhas_preferidas": {"type": "array", "items": {"type": "string"}}},
            "required": ["lat_origem", "lon_origem", "lat_destino", "lon_destino"]}}},
    {"type": "function", "function": {
        "name": "consultar_eventos_ativos",
        "description": "Consulta eventos operacionais (desvio, buraco, atraso, viagem que não saiu) ativos ou homologados pelo CCO para uma lista de linhas.",
        "parameters": {"type": "object", "properties": {
            "linhas": {"type": "array", "items": {"type": "string"}}},
            "required": ["linhas"]}}},
    {"type": "function", "function": {
        "name": "salvar_preferencias",
        "description": "Guarda preferências do usuário para as próximas consultas.",
        "parameters": {"type": "object", "properties": {
            "linhas_preferidas": {"type": "array", "items": {"type": "string"}},
            "linhas_evitadas": {"type": "array", "items": {"type": "string"}},
            "caminhada_maxima_m": {"type": "integer"},
            "receber_whatsapp": {"type": "boolean"},
            "nome": {"type": "string"},
            "outras": {"type": "string"}}}}},
    {"type": "function", "function": {
        "name": "registrar_pedido",
        "description": "Registra um pedido de viagem e ativa a vigília proativa (origem, destino, horário e linha escolhida) para avisar o usuário perto da hora e em caso de eventos.",
        "parameters": {"type": "object", "properties": {
            "origem": {"type": "object", "properties": {"nome": {"type": "string"}, "lat": {"type": "number"}, "lon": {"type": "number"}}},
            "destino": {"type": "object", "properties": {"nome": {"type": "string"}, "lat": {"type": "number"}, "lon": {"type": "number"}}},
            "horarios": {"type": "array", "items": {"type": "string"}, "description": "ISO 8601 no fuso do Rio"},
            "linha": {"type": "string", "description": "Código da linha de ônibus escolhida (ex: 557)"}},
            "required": ["origem", "destino", "horarios"]}}},
    {"type": "function", "function": {
        "name": "atualizar_status_vigilia",
        "description": "Atualiza o estado da vigília ativa do usuário (peguei, mudar_rota, manter ou parar).",
        "parameters": {"type": "object", "properties": {
            "acao": {"type": "string", "enum": ["peguei", "mudar_rota", "manter", "parar"]}},
            "required": ["acao"]}}},
]


def hora_rio(t):
    return dt.datetime.fromtimestamp(t, FUSO_RIO).strftime("%Hh%M")


def resume_planejamento(res):
    """Versão compacta do resultado para o modelo de linguagem (menos tokens, horários já formatados)."""
    def perna(p):
        return {"linha": p["linha"], "nome": p["nome"], "sentido": p["sentido"],
                "embarque": p["embarque_ponto"], "desembarque": p["desembarque_ponto"], "paradas": p["paradas"],
                "caminhada_ate_embarque_min": p["caminhada_ate_ponto_min"],
                "proximos_onibus": [f"{hora_rio(b['chegada'])} (em {b['em_min']:.0f} min)" for b in p["proximos_onibus"]],
                "espera": p["origem_da_espera"], "intervalo_programado_min": p["intervalo_programado_min"],
                "embarque_previsto": hora_rio(p["embarque_previsto"]), "chegada_ao_desembarque": hora_rio(p["chegada_prevista"])}
    def opcao(o):
        return {"duracao_min": o["duracao_min"], "chegada_ao_destino": hora_rio(o["chegada_destino"]),
                "baldeacoes": o["baldeacoes"], "caminhada_final_min": o["caminhada_final_min"],
                "precisao": o["precisao"], "pernas": [perna(p) for p in o["pernas"]]}
    out = {"consultado_em": hora_rio(res["instante"]), "opcoes": [opcao(o) for o in res["opcoes"]]}
    if res.get("aviso"): out["aviso"] = res["aviso"]
    return out


class Agente:
    def __init__(self, planejador, llm=None, triagem=None, vigilia=None, modo_mock=None):
        self.plan = planejador
        self.triagem = triagem
        self.vigilia = vigilia
        if modo_mock is None:
            modo_mock = os.environ.get("MODO_MOCK", "").lower() in ("1", "true", "sim")
        self.modo_mock = modo_mock
        if llm is not None:
            self.llm = llm
        elif self.modo_mock:
            self.llm = None
        else:
            try:
                self.llm = ClienteLLM()
            except Exception as e:
                print(f"[Agente] OPENROUTER_API_KEY ausente ({e}); ativando fallback automático para MODO_MOCK.")
                self.modo_mock = True
                self.llm = None
        self.trava = threading.Lock(); self.usuarios = self._carrega()

    def _carrega(self):
        if os.path.exists(ARQ_USUARIOS):
            with open(ARQ_USUARIOS, encoding="utf-8") as f: return json.load(f)
        return {}

    def _salva(self):
        os.makedirs(os.path.dirname(ARQ_USUARIOS), exist_ok=True)
        with open(ARQ_USUARIOS, "w", encoding="utf-8") as f: json.dump(self.usuarios, f, ensure_ascii=False, indent=1)

    def usuario(self, uid):
        return self.usuarios.setdefault(uid, {"perfil": {}, "pedidos": [], "historico": []})

    def _funcoes(self, uid):
        u = self.usuario(uid)

        def consultar_eventos_ativos(linhas):
            if self.triagem is None:
                return {"eventos": []}
            alvo = {str(x) for x in (linhas or [])}
            homologados = self.triagem.eventos_homologados(alvo)
            todos = [it for it in self.triagem.listar() if it["servico"] in alvo and it["recomendacao"] == "avisar"]
            vistos = {e["id_evento"] for e in homologados}
            res = [
                {
                    "id_evento": e["id_evento"], "linha": e["servico"], "tipo": e["tipo"],
                    "homologado_cco": True, "texto": e["texto_final"] or e["texto_sugerido"],
                    "confianca": e["confianca_triagem"],
                }
                for e in homologados
            ]
            for e in todos:
                if e["id_evento"] not in vistos and e["decisao_humana"] is None:
                    res.append({
                        "id_evento": e["id_evento"], "linha": e["servico"], "tipo": e["tipo"],
                        "homologado_cco": False, "texto": e["texto_sugerido"] or e["descricao"],
                        "confianca": e["confianca_triagem"],
                    })
            return {"eventos": res[:8]}

        def planejar_viagem(lat_origem, lon_origem, lat_destino, lon_destino, horario_partida=None, linhas_preferidas=None):
            self._ultima_viagem[uid] = (lat_origem, lon_origem, lat_destino, lon_destino)
            inst = dt.datetime.fromisoformat(horario_partida).timestamp() if horario_partida else None
            pref = linhas_preferidas or u["perfil"].get("linhas_preferidas")
            raio = min(int(u["perfil"].get("caminhada_maxima_m") or 3000), 3000)
            evitar = set(u["perfil"].get("linhas_evitadas") or [])
            res = self.plan.planeja(lat_origem, lon_origem, lat_destino, lon_destino, raio_m=raio, linhas_preferidas=pref, instante=inst, linhas_evitadas=evitar)
            resumo = resume_planejamento(res)
            # Enriquece com eventos ativos das linhas sugeridas
            linhas_ret = [p["linha"] for o in resumo["opcoes"] for p in o["pernas"]]
            if linhas_ret and self.triagem is not None:
                evts = consultar_eventos_ativos(linhas_ret)["eventos"]
                if evts:
                    resumo["eventos_ativos"] = evts
            # Ativa vigília automaticamente para a linha principal recomendada (tanto para 'agora' quanto horário marcado)
            if self.vigilia is not None and resumo["opcoes"]:
                p0 = resumo["opcoes"][0]["pernas"][0]
                self.vigilia.criar_vigilia(
                    uid,
                    origem={"nome": p0["embarque"], "lat": lat_origem, "lon": lon_origem},
                    destino={"nome": p0["desembarque"], "lat": lat_destino, "lon": lon_destino},
                    horario_partida=horario_partida,
                    linha=p0["linha"],
                    ponto_embarque=p0["embarque"],
                )
            return resumo

        def salvar_preferencias(**prefs):
            u["perfil"].update({k: v for k, v in prefs.items() if v is not None}); self._salva()
            return {"ok": True, "perfil": u["perfil"]}

        def registrar_pedido(origem, destino, horarios, linha=None):
            linha_escolhida = str(linha or (u["perfil"].get("linhas_preferidas") or ["557"])[0])
            u["pedidos"].append({"origem": origem, "destino": destino, "horarios": horarios, "linha": linha_escolhida,
                                 "criado_em": dt.datetime.now(FUSO_RIO).isoformat(timespec="seconds")})
            self._salva()
            vig_info = None
            if self.vigilia is not None:
                vig_info = self.vigilia.criar_vigilia(
                    uid, origem, destino, horario_partida=(horarios[0] if horarios else None), linha=linha_escolhida
                )
            return {"ok": True, "total_pedidos": len(u["pedidos"]), "vigilia": vig_info}

        def atualizar_status_vigilia(acao):
            if self.vigilia is None:
                return {"ok": False, "erro": "Motor de vigília não disponível"}
            return self.vigilia.aplicar_acao_usuario(uid, acao)

        return {"geocodificar_endereco": lambda endereco: geocodifica(endereco),
                "planejar_viagem": planejar_viagem,
                "consultar_eventos_ativos": consultar_eventos_ativos,
                "salvar_preferencias": salvar_preferencias,
                "registrar_pedido": registrar_pedido,
                "atualizar_status_vigilia": atualizar_status_vigilia}

    def _responde_mock(self, uid, mensagem, lat=None, lon=None):
        """Modo mock local (sem OPENROUTER_API_KEY) para testar todo o fluxo E2E com ferramentas reais."""
        import re
        low = mensagem.lower()
        if any(w in low for w in ("peguei", "embarquei", "já estou no ônibus")):
            if self.vigilia:
                return self.vigilia.aplicar_acao_usuario(uid, "peguei")["resposta"]
        if any(w in low for w in ("mudar", "trocar", "alternativa")):
            if self.vigilia:
                return self.vigilia.aplicar_acao_usuario(uid, "mudar_rota")["resposta"]
        if any(w in low for w in ("parar", "cancelar", "não vou")):
            if self.vigilia:
                return self.vigilia.aplicar_acao_usuario(uid, "parar")["resposta"]

        # Nunca assume o horário: pergunta se o passageiro não informou quando deseja sair
        tem_horario = bool(
            re.search(r"\b(\d{1,2}\s*h(?:\s*\d{2})?|\d{1,2}:\d{2}|agora|já|imediato|hoje\s+às|amanhã)\b", low)
        )
        if not tem_horario:
            return "Para qual horário você quer sair? (Ex.: agora, às 14h30 ou amanhã às 8h)"

        m_linha = re.search(r"\b(\d{3})\b", mensagem)
        perfil = self.usuario(uid)["perfil"]
        linha = m_linha.group(1) if m_linha else str((perfil.get("linhas_preferidas") or ["557"])[0])
        casa_lat = perfil.get("casa_lat")
        casa_lon = perfil.get("casa_lon")
        origem_nome = perfil.get("logradouro") or perfil.get("bairro") or "Origem informada"
        o = {"nome": origem_nome, "lat": lat if lat is not None else (casa_lat if casa_lat is not None else -22.9718),
             "lon": lon if lon is not None else (casa_lon if casa_lon is not None else -43.1865)}
        d = {"nome": "Destino informado", "lat": -22.9068, "lon": -43.1729}
        funcs = self._funcoes(uid)
        evts = funcs["consultar_eventos_ativos"]([linha]).get("eventos", [])
        aviso_evt = ""
        if evts:
            e0 = evts[0]
            tag = "Alerta homologado pelo CCO" if e0["homologado_cco"] else "Possível ocorrência"
            aviso_evt = f"\n⚠️ {tag} na {linha}: {e0['texto']}"
        funcs["salvar_preferencias"](linhas_preferidas=[linha])
        funcs["registrar_pedido"](o, d, [], linha=linha)
        return (
            f"[Modo Mock] Entendi! Ativei sua vigília para a linha {linha}. "
            f"O próximo ônibus tem previsão entre 5 e 8 min no seu ponto.{aviso_evt}\n"
            f"Te aviso perto da hora de sair e imediatamente se o CCO homologar algum desvio ou atraso."
        )

    def _link_mapa(self, uid):
        """Link do mapa interativo já no modo origem → destino com a viagem planejada nesta resposta."""
        v = self._ultima_viagem.pop(uid, None)
        if not v: return ""
        base = os.environ.get("APP_URL", "http://localhost:8080").rstrip("/")
        url = f"{base}/app/mapa?modo=rota&de={v[0]:.6f},{v[1]:.6f}&para={v[2]:.6f},{v[3]:.6f}"
        return "\n\nVisualize sua viagem no mapa interativo do aplicativo: " + url

    def responde(self, uid, mensagem, lat=None, lon=None):
        if not hasattr(self, "_ultima_viagem"): self._ultima_viagem = {}
        self._ultima_viagem.pop(uid, None)
        with self.trava:
            u = self.usuario(uid)
            if self.modo_mock or self.llm is None:
                texto = self._responde_mock(uid, mensagem, lat, lon)
                u["historico"] += [{"role": "user", "content": mensagem}, {"role": "assistant", "content": texto}]
                u["historico"] = u["historico"][-MAX_HISTORICO:]
                self._salva()
                return texto
            agora = dt.datetime.fromtimestamp(self.plan.fonte.agora(), FUSO_RIO)
            contexto = f"Agora no Rio: {agora.strftime('%A %d/%m/%Y %H:%M')} (UTC-3)."
            if lat is not None and lon is not None: contexto += f" Localização atual do usuário: lat {lat}, lon {lon}."
            if u["perfil"]:
                contexto += f" Perfil salvo: {json.dumps(u['perfil'], ensure_ascii=False)}."
                if u["perfil"].get("casa_lat") is not None and u["perfil"].get("casa_lon") is not None:
                    casa_end = ", ".join(p for p in (u["perfil"].get("logradouro"), u["perfil"].get("bairro")) if p) or "Casa cadastrada"
                    contexto += f" Casa do usuário: {casa_end} (lat {u['perfil']['casa_lat']}, lon {u['perfil']['casa_lon']}). Use como origem se disser 'de casa' ou sem GPS."
            if self.vigilia:
                vig = self.vigilia.obter_vigilia(uid)
                if vig:
                    contexto += f" Vigília ativa: linha {vig['linha']}, estado {vig['estado']}, ponto {vig['ponto_embarque']}."
            msgs = [{"role": "system", "content": PROMPT + "\n" + contexto}] + u["historico"][-MAX_HISTORICO:]
            msgs.append({"role": "user", "content": mensagem})
            texto, completas = executa_com_ferramentas(self.llm, msgs, FERRAMENTAS, self._funcoes(uid))
            texto += self._link_mapa(uid)  # todo plano de viagem termina com o link do mapa
            # guarda só usuário e respostas finais do assistente, para o histórico não crescer com resultados de ferramentas
            u["historico"] += [{"role": "user", "content": mensagem}, {"role": "assistant", "content": texto}]
            u["historico"] = u["historico"][-MAX_HISTORICO:]
            self._salva()
            return texto
