"""API HTTP do Monitor Inteligente da Mobilidade (servidor único: API, motor do mapa e frontends).

    cd backend
    uvicorn api:app --host 0.0.0.0 --port 8000

Entrega:
    /api/*        mapa (mapa.py: mesmas rotas do map-sdk em Rust), previsão, rotas, chat do agente
    /engine/*     motor do mapa (wasm) de backend/map-sdk/engine
    /whatsapp/    simulação de WhatsApp compilada (whatsapp_interface/dist)
    /*            frontend React compilado (frontend/dist), com fallback de SPA

Variáveis de ambiente:
    OPENROUTER_API_KEY, OPENROUTER_MODEL   modelo conversacional (ver agente/llm.py)
    MOBILIDADE_DIR / GTFS_ZIP              dados do desafio (ver previsao/config.py)
    MAP_SDK_ENGINE, FRONTEND_DIST, WHATSAPP_DIST   pastas estáticas (padrões relativos ao repositório)
    REPLAY_GPS, REPLAY_INICIO              opcional: replay de um arquivo de GPS em vez do feed ao vivo
                                           (ex.: REPLAY_INICIO=2026-11-21T13:20:00Z)
"""
import datetime as dt, os

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import mapa
from agente.vigilia import MotorVigilia
from eventos import DetectorContinuo, ServicoTriagem

from previsao.ao_vivo import FonteAoVivo
from previsao.extras import carrega_extras
from previsao.geocodificacao import geocodifica
from previsao.gtfs import carrega_rede
from previsao.rotas import Planejador
from previsao.tempos import carrega as carrega_tempos

rede = carrega_rede(); extras = carrega_extras(rede)
fonte = FonteAoVivo(rede, extras)
if os.environ.get("REPLAY_GPS"):
    ini = dt.datetime.fromisoformat(os.environ["REPLAY_INICIO"].replace("Z", "+00:00")).timestamp()
    fonte.carrega_replay(os.environ["REPLAY_GPS"].split(","), ini)
else:
    fonte.inicia()
planejador = Planejador(rede, extras, carrega_tempos("tempos.json"), fonte)
motor_vigilia = MotorVigilia(planejador)

_agente = None
def agente():
    global _agente
    if _agente is None:
        from agente.agente import Agente
        _agente = Agente(planejador, triagem=triagem, vigilia=motor_vigilia)
    return _agente


app = FastAPI(title="Monitor Inteligente da Mobilidade")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.add_middleware(GZipMiddleware, minimum_size=1024)  # frota e rede têm alguns MB de JSON
print("mapa: %d linhas, %d veículos, %d eventos" % mapa.carrega())
app.include_router(mapa.router)

import json as _json, threading as _threading, time as _time
triagem = ServicoTriagem(
    eventos_brutos=_json.loads(mapa._fixos["eventos"]),
    meta=_json.loads(mapa._fixos["meta"]),
)
detector_continuo = DetectorContinuo(planejador, triagem)

def _inicia_monitoramento_continuo(intervalo_s: int = 30):
    def _laco():
        _time.sleep(5)
        while True:
            try:
                detector_continuo.executar_passo()
                motor_vigilia.executar_ciclo(forcar_agora=False)
            except Exception:
                pass
            _time.sleep(intervalo_s)
    _threading.Thread(target=_laco, daemon=True, name="monitoramento-continuo").start()

_inicia_monitoramento_continuo(int(os.environ.get("INTERVALO_DETECTOR_S", "30")))

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINE = os.environ.get("MAP_SDK_ENGINE", os.path.join(RAIZ, "backend", "map-sdk", "engine"))
FRONTEND = os.environ.get("FRONTEND_DIST", os.path.join(RAIZ, "frontend", "dist"))
WHATSAPP = os.environ.get("WHATSAPP_DIST", os.path.join(RAIZ, "whatsapp_interface", "dist"))


class Mensagem(BaseModel):
    usuario_id: str
    mensagem: str
    lat: float | None = None
    lon: float | None = None


@app.get("/api/saude")
def saude():
    return {"ok": True, "modo": "replay" if fonte.replay else "ao_vivo", "instante": fonte.agora(),
            "veiculos": len(fonte.regs), "ultima_atualizacao": fonte.ultima_atualizacao, "erro": fonte.ultimo_erro,
            "monitoramento": detector_continuo.status()}


@app.post("/api/chat")
def chat(m: Mensagem):
    try:
        return {"resposta": agente().responde(m.usuario_id, m.mensagem, m.lat, m.lon)}
    except Exception as e:
        raise HTTPException(500, f"Falha no agente: {e}")


@app.get("/api/rotas")
def rotas(lat_a: float, lon_a: float, lat_b: float, lon_b: float, horario: str | None = None, linhas: str | None = None):
    inst = dt.datetime.fromisoformat(horario.replace("Z", "+00:00")).timestamp() if horario else None
    return planejador.planeja(lat_a, lon_a, lat_b, lon_b, instante=inst, linhas_preferidas=linhas.split(",") if linhas else None)


@app.get("/api/aovivo/veiculos")
def aovivo_veiculos(linhas: str | None = None):
    """Posição atual dos ônibus (GPS ao vivo). `linhas=629,483` filtra; sem filtro, a frota toda."""
    sel = set(linhas.split(",")) if linhas else None
    return {"instante": fonte.agora(), "veiculos": planejador.veiculos(sel)}


@app.get("/api/aovivo/ponto/{stop_id}")
def aovivo_ponto(stop_id: str, linhas: str | None = None):
    """Próximos ônibus previstos no ponto, pelo modelo de chegada sobre o GPS ao vivo."""
    sel = set(linhas.split(",")) if linhas else None
    return {"instante": fonte.agora(), "chegadas": planejador.chegadas_no_ponto(stop_id, sel)}


@app.get("/api/geocodificar")
def geocodificar(endereco: str):
    return geocodifica(endereco)


@app.get("/api/usuarios/{uid}")
def usuario(uid: str):
    u = agente().usuario(uid)
    return {"perfil": u["perfil"], "pedidos": u["pedidos"], "vigilia": motor_vigilia.obter_vigilia(uid)}


class PerfilUsuarioBody(BaseModel):
    nome: str | None = None
    celular: str | None = None
    bairro: str | None = None
    logradouro: str | None = None
    casa_lat: float | None = None
    casa_lon: float | None = None
    horario_ida: str | None = None
    horario_volta: str | None = None
    receber_whatsapp: bool | None = None
    acessibilidade: bool | None = None
    linhas_preferidas: list[str] | None = None


@app.post("/api/usuarios/{uid}/perfil")
def salvar_perfil_usuario(uid: str, body: PerfilUsuarioBody):
    ag = agente()
    with ag.trava:
        u = ag.usuario(uid)
        dados = {k: v for k, v in body.model_dump().items() if v is not None}
        u["perfil"].update(dados)
        ag._salva()
        return {"ok": True, "perfil": u["perfil"]}


class DecisaoHumanaBody(BaseModel):
    decisao_humana: str
    operador: str = "Operador CCO"
    papel: str = "cliente"
    texto_final: str | None = None


class SimularEventoBody(BaseModel):
    tipo: str = "desvio"
    servico: str = "557"
    destino: str = "Copacabana"
    ponto_nome: str = "Av. Nossa Sra. de Copacabana"
    descricao: str = ""
    lon: float = -43.1865
    lat: float = -22.9718


@app.get("/api/triagem")
def listar_triagem(status: str | None = None, tipo: str | None = None, servico: str | None = None):
    return {
        "metricas": triagem.metricas(),
        "monitoramento": detector_continuo.status(),
        "itens": triagem.listar(status=status, tipo=tipo, servico=servico),
    }


@app.post("/api/triagem/{id_evento}/avaliar")
def avaliar_triagem(id_evento: str):
    try:
        item = triagem.avaliar_com_llm(id_evento)
        return {"item": item, "metricas": triagem.metricas()}
    except KeyError as e:
        raise HTTPException(404, str(e))
    except Exception as e:
        raise HTTPException(500, f"Falha na avaliação com IA: {e}")


@app.post("/api/triagem/{id_evento}/decidir")
def decidir_triagem(id_evento: str, body: DecisaoHumanaBody):
    if body.papel != "gestor":
        raise HTTPException(403, "Apenas gestores podem aceitar, ajustar ou rejeitar eventos.")
    try:
        item, metricas = triagem.decidir(id_evento, body.decisao_humana, body.operador, body.texto_final)
        notificacoes = motor_vigilia.processar_evento_homologado(item) if item.get("homologado_para_aviso") else []
        return {"item": item, "metricas": metricas, "notificacoes_disparadas": len(notificacoes)}
    except KeyError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))


class AcaoVigiliaBody(BaseModel):
    acao: str


def _garantir_vigilia(usuario_id: str) -> dict:
    vig = motor_vigilia.obter_vigilia(usuario_id)
    if vig is not None:
        return vig
    perfil = agente().usuario(usuario_id)["perfil"]
    linha = str((perfil.get("linhas_preferidas") or ["557"])[0])
    casa_lat = float(perfil.get("casa_lat") or -22.9686)
    casa_lon = float(perfil.get("casa_lon") or -43.1861)
    ponto = perfil.get("logradouro") or perfil.get("bairro") or "Ponto próximo à sua casa"
    return motor_vigilia.criar_vigilia(
        usuario_id,
        origem={"nome": ponto, "lat": casa_lat, "lon": casa_lon},
        destino={"nome": "Centro", "lat": -22.9068, "lon": -43.1729},
        linha=linha,
        ponto_embarque=ponto,
    )


@app.get("/api/notificacoes/{usuario_id}")
def notificacoes_usuario(usuario_id: str):
    return motor_vigilia.consumir_notificacoes(usuario_id)


@app.post("/api/vigilias/{usuario_id}/acao")
def acao_vigilia(usuario_id: str, body: AcaoVigiliaBody):
    return motor_vigilia.aplicar_acao_usuario(usuario_id, body.acao)


@app.post("/api/vigilias/{usuario_id}/ciclo")
def ciclo_vigilia(usuario_id: str, forcar: bool = True):
    _garantir_vigilia(usuario_id)
    enviadas = motor_vigilia.executar_ciclo(usuario_id=usuario_id, forcar_agora=forcar)
    return {"enviadas": len(enviadas), "vigilia": motor_vigilia.obter_vigilia(usuario_id)}


@app.post("/api/vigilias/{usuario_id}/simular-evento")
def simular_evento_na_rota(usuario_id: str):
    """Cria um evento bloqueante de desvio na rota ativa (usando casa/origem), homologa como CCO Demo e dispara rota alternativa."""
    vig = _garantir_vigilia(usuario_id)
    origem = vig.get("origem") or {}
    linha = str(vig["linha"])
    ponto = vig.get("ponto_embarque") or origem.get("nome") or "Ponto da sua rota"
    lat = float(origem.get("lat") or -22.9686)
    lon = float(origem.get("lon") or -43.1861)
    ev = triagem.simular_evento(
        tipo="desvio",
        servico=linha,
        destino=(vig.get("destino") or {}).get("nome", "Destino"),
        ponto_nome=ponto,
        descricao=f"Desvio bloqueante simulado na linha {linha} próximo a {ponto}",
        lon=lon,
        lat=lat,
    )
    decidido, _ = triagem.decidir(ev["id_evento"], "aceitou", "CCO (Simulação Demo)")
    notifs = motor_vigilia.processar_evento_homologado(decidido)
    return {
        "ok": True,
        "evento": decidido,
        "notificacoes_disparadas": len(notifs),
        "vigilia": motor_vigilia.obter_vigilia(usuario_id),
    }


@app.get("/api/vigilias")
def listar_vigilias():
    return {"vigilias": motor_vigilia.listar_vigilias(), "suprimidas_guardiao": motor_vigilia.guardiao.suprimidas[-20:]}


@app.post("/api/triagem/simular")
def simular_evento(body: SimularEventoBody):
    try:
        item = triagem.simular_evento(
            tipo=body.tipo,
            servico=body.servico,
            destino=body.destino,
            ponto_nome=body.ponto_nome,
            descricao=body.descricao,
            lon=body.lon,
            lat=body.lat,
        )
        return {"item": item, "metricas": triagem.metricas()}
    except ValueError as e:
        raise HTTPException(400, str(e))


# ---------- arquivos estáticos (registrados por último: as rotas /api têm prioridade) ----------

@app.get("/engine/{caminho:path}")
def engine(caminho: str):
    """Motor do mapa; o .wasm vai pré-comprimido (.gz) quando existir, como no servidor Rust."""
    arq = os.path.realpath(os.path.join(ENGINE, caminho))
    if not arq.startswith(os.path.realpath(ENGINE)) or not os.path.isfile(arq): raise HTTPException(404)
    cab = {"Cache-Control": "public, max-age=3600"}
    if os.path.isfile(arq + ".gz"):
        tipo = "application/wasm" if arq.endswith(".wasm") else None
        return FileResponse(arq + ".gz", media_type=tipo, headers={**cab, "Content-Encoding": "gzip"})
    return FileResponse(arq, headers=cab)


if os.path.isfile(os.path.join(WHATSAPP, "index.html")):
    app.mount("/whatsapp", StaticFiles(directory=WHATSAPP, html=True), name="whatsapp")

if os.path.isfile(os.path.join(FRONTEND, "index.html")):
    @app.get("/{caminho:path}")
    def spa(caminho: str):
        arq = os.path.realpath(os.path.join(FRONTEND, caminho))
        if caminho and arq.startswith(os.path.realpath(FRONTEND)) and os.path.isfile(arq): return FileResponse(arq)
        if caminho.startswith("api/"): raise HTTPException(404, "rota desconhecida")
        return FileResponse(os.path.join(FRONTEND, "index.html"))
