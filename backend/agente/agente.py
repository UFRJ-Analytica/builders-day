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
1. Descobrir a origem (A) e o destino (B). A origem padrão é a localização atual do usuário, se ela vier no contexto.
   O destino é um endereço digitado: use a ferramenta geocodificar_endereco e confirme o lugar quando houver dúvida.
2. Descobrir quando ele quer sair: agora, ou um ou mais horários marcados (datas avulsas, ex.: amanhã às 9h).
3. Chamar planejar_viagem para cada horário e responder: linha, ponto de embarque, quando passa o próximo ônibus,
   se precisa trocar de ônibus, a caminhada e a hora prevista de chegada ao destino.
4. Guardar preferências (linhas preferidas ou evitadas, caminhada máxima, canal WhatsApp ou só app) com salvar_preferencias,
   e registrar pedidos marcados com registrar_pedido.

Regras:
- Nunca invente horários, linhas ou pontos: use só o que as ferramentas devolverem.
- Diga de onde vem a espera: "ao vivo" (GPS do ônibus) ou "pelo intervalo programado" (estimativa).
- Se a precisão vier "baixa", avise que a previsão é menos precisa por estar a mais de 20 minutos.
- Se houver rotas indisponíveis (sem ônibus programado agora), mencione-as em uma linha.
- Horários sempre no fuso do Rio de Janeiro (UTC-3), no formato 14h35.
"""

FERRAMENTAS = [
    {"type": "function", "function": {
        "name": "geocodificar_endereco",
        "description": "Converte um endereço ou lugar do Rio de Janeiro em latitude e longitude.",
        "parameters": {"type": "object", "properties": {"endereco": {"type": "string"}}, "required": ["endereco"]}}},
    {"type": "function", "function": {
        "name": "planejar_viagem",
        "description": "Lista as melhores opções de ônibus de A até B (diretas e com uma baldeação), com os próximos ônibus no ponto de embarque e a hora prevista de chegada.",
        "parameters": {"type": "object", "properties": {
            "lat_origem": {"type": "number"}, "lon_origem": {"type": "number"},
            "lat_destino": {"type": "number"}, "lon_destino": {"type": "number"},
            "horario_partida": {"type": "string", "description": "ISO 8601 no fuso do Rio, ex. 2026-11-29T09:00:00-03:00. Omitir para agora."},
            "linhas_preferidas": {"type": "array", "items": {"type": "string"}}},
            "required": ["lat_origem", "lon_origem", "lat_destino", "lon_destino"]}}},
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
        "description": "Registra um pedido de viagem marcado (origem, destino e um ou mais horários) para avisar o usuário perto da hora.",
        "parameters": {"type": "object", "properties": {
            "origem": {"type": "object", "properties": {"nome": {"type": "string"}, "lat": {"type": "number"}, "lon": {"type": "number"}}},
            "destino": {"type": "object", "properties": {"nome": {"type": "string"}, "lat": {"type": "number"}, "lon": {"type": "number"}}},
            "horarios": {"type": "array", "items": {"type": "string"}, "description": "ISO 8601 no fuso do Rio"}},
            "required": ["origem", "destino", "horarios"]}}},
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
    out = {"consultado_em": hora_rio(res["instante"]), "opcoes": [opcao(o) for o in res["opcoes"]],
           "rotas_indisponiveis": [" + ".join(p["linha"] for p in o["pernas"]) for o in res["indisponiveis"]]}
    if res.get("aviso"): out["aviso"] = res["aviso"]
    return out


class Agente:
    def __init__(self, planejador, llm=None):
        self.plan = planejador; self.llm = llm or ClienteLLM()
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

        def planejar_viagem(lat_origem, lon_origem, lat_destino, lon_destino, horario_partida=None, linhas_preferidas=None):
            inst = dt.datetime.fromisoformat(horario_partida).timestamp() if horario_partida else None
            pref = linhas_preferidas or u["perfil"].get("linhas_preferidas")
            raio = min(int(u["perfil"].get("caminhada_maxima_m") or 3000), 3000)
            res = self.plan.planeja(lat_origem, lon_origem, lat_destino, lon_destino, raio_m=raio, linhas_preferidas=pref, instante=inst)
            evitar = set(u["perfil"].get("linhas_evitadas") or [])
            if evitar: res["opcoes"] = [o for o in res["opcoes"] if not any(p["linha"] in evitar for p in o["pernas"])]
            return resume_planejamento(res)

        def salvar_preferencias(**prefs):
            u["perfil"].update({k: v for k, v in prefs.items() if v is not None}); self._salva()
            return {"ok": True, "perfil": u["perfil"]}

        def registrar_pedido(origem, destino, horarios):
            u["pedidos"].append({"origem": origem, "destino": destino, "horarios": horarios,
                                 "criado_em": dt.datetime.now(FUSO_RIO).isoformat(timespec="seconds")})
            self._salva(); return {"ok": True, "total_pedidos": len(u["pedidos"])}

        return {"geocodificar_endereco": lambda endereco: geocodifica(endereco),
                "planejar_viagem": planejar_viagem, "salvar_preferencias": salvar_preferencias,
                "registrar_pedido": registrar_pedido}

    def responde(self, uid, mensagem, lat=None, lon=None):
        with self.trava:
            u = self.usuario(uid)
            agora = dt.datetime.fromtimestamp(self.plan.fonte.agora(), FUSO_RIO)
            contexto = f"Agora no Rio: {agora.strftime('%A %d/%m/%Y %H:%M')} (UTC-3)."
            if lat is not None and lon is not None: contexto += f" Localização atual do usuário: lat {lat}, lon {lon}."
            if u["perfil"]: contexto += f" Perfil salvo: {json.dumps(u['perfil'], ensure_ascii=False)}."
            msgs = [{"role": "system", "content": PROMPT + "\n" + contexto}] + u["historico"][-MAX_HISTORICO:]
            msgs.append({"role": "user", "content": mensagem})
            texto, completas = executa_com_ferramentas(self.llm, msgs, FERRAMENTAS, self._funcoes(uid))
            # guarda só usuário e respostas finais do assistente, para o histórico não crescer com resultados de ferramentas
            u["historico"] += [{"role": "user", "content": mensagem}, {"role": "assistant", "content": texto}]
            u["historico"] = u["historico"][-MAX_HISTORICO:]
            self._salva()
            return texto
