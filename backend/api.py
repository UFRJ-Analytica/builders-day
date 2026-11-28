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

_agente = None
def agente():
    global _agente
    if _agente is None:
        from agente.agente import Agente
        _agente = Agente(planejador)
    return _agente


app = FastAPI(title="Monitor Inteligente da Mobilidade")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.add_middleware(GZipMiddleware, minimum_size=1024)  # frota e rede têm alguns MB de JSON
print("mapa: %d linhas, %d veículos, %d eventos" % mapa.carrega())
app.include_router(mapa.router)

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
            "veiculos": len(fonte.regs), "ultima_atualizacao": fonte.ultima_atualizacao, "erro": fonte.ultimo_erro}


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
    return {"perfil": u["perfil"], "pedidos": u["pedidos"]}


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
