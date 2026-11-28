"""API HTTP do Monitor Inteligente da Mobilidade.

    cd backend
    uvicorn api:app --host 0.0.0.0 --port 8000

Variáveis de ambiente:
    OPENROUTER_API_KEY, OPENROUTER_MODEL   modelo conversacional (ver agente/llm.py)
    MOBILIDADE_DIR / GTFS_ZIP              dados do desafio (ver previsao/config.py)
    REPLAY_GPS, REPLAY_INICIO              opcional: replay de um arquivo de GPS em vez do feed ao vivo
                                           (ex.: REPLAY_INICIO=2026-11-21T13:20:00Z)
"""
import datetime as dt, os

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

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


@app.get("/api/geocodificar")
def geocodificar(endereco: str):
    return geocodifica(endereco)


@app.get("/api/usuarios/{uid}")
def usuario(uid: str):
    u = agente().usuario(uid)
    return {"perfil": u["perfil"], "pedidos": u["pedidos"]}
