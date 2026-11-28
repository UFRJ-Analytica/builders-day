"""Rotas do mapa (as mesmas do servidor Rust de backend/map-sdk), servidas pelo FastAPI.

Lê backend/map-sdk/data/bundle.json.gz (gerado por `map-sdk ingest`) e devolve as respostas
prontas, serializadas uma vez na partida, como o servidor Rust fazia. O frontend React
não muda: continua chamando /api/meta, /api/linhas, /api/frota etc.
"""
import gzip, json, math, os

from fastapi import APIRouter, Body, HTTPException
from fastapi.responses import Response

AQUI = os.path.dirname(os.path.abspath(__file__))
BUNDLE = os.environ.get("MAP_SDK_DATA", os.path.join(AQUI, "map-sdk", "data", "bundle.json.gz"))

router = APIRouter()
_fixos: dict[str, bytes] = {}
_clientes: list = []


def _dist_segmento_m(p, a, b):
    """Distância (m) do ponto p ao segmento a-b, em projeção local equirretangular."""
    kx = 111320 * math.cos(math.radians(p[1])); ky = 110540
    px, py = p[0] * kx, p[1] * ky; ax, ay = a[0] * kx, a[1] * ky; bx, by = b[0] * kx, b[1] * ky
    vx, vy = bx - ax, by - ay; l2 = vx * vx + vy * vy
    t = 0 if l2 == 0 else max(0, min(1, ((px - ax) * vx + (py - ay) * vy) / l2))
    return math.hypot(px - (ax + t * vx), py - (ay + t * vy))


def simplificar(c, tol_m):
    """Douglas-Peucker, como geo::simplificar do map-sdk."""
    if len(c) < 3: return c
    manter = [False] * len(c); manter[0] = manter[-1] = True; pilha = [(0, len(c) - 1)]
    while pilha:
        a, b = pilha.pop(); pior, idx = 0.0, 0
        for i in range(a + 1, b):
            d = _dist_segmento_m(c[i], c[a], c[b])
            if d > pior: pior, idx = d, i
        if pior > tol_m:
            manter[idx] = True; pilha += [(a, idx), (idx, b)]
    return [p for p, m in zip(c, manter) if m]


def carrega():
    with gzip.open(BUNDLE, "rt", encoding="utf-8") as f: b = json.load(f)
    put = lambda k, v: _fixos.__setitem__(k, json.dumps(v, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    put("meta", {"t0": b["t0"], "t1": b["t1"], "dia": b["dia"], "linhas": len(b["linhas"]), "veiculos": len(b["frota"]),
                 "destaques": [l["servico"] for l in b["linhas"] if l["destaque"]]})
    put("linhas", [{"servico": l["servico"], "nome": l["nome"], "cor": l["cor"], "cor_texto": l["cor_texto"],
                    "consorcio": l["consorcio"], "modo": l["modo"], "destaque": l["destaque"], "ind": l["ind"],
                    "km": l["tracados"][0]["km"] if l["tracados"] else None,
                    "pontos": len(l["tracados"][0]["pontos"]) if l["tracados"] else None} for l in b["linhas"]])
    feats = []
    for l in b["linhas"]:
        dirs = set()
        for t in l["tracados"]:
            if t["direcao"] in dirs: continue
            dirs.add(t["direcao"])
            feats.append({"type": "Feature",
                          "properties": {"servico": l["servico"], "cor": l["cor"], "consorcio": l["consorcio"], "modo": l["modo"],
                                         "vel": l["ind"]["vel_media"], "veiculos": l["ind"]["veiculos"]},
                          "geometry": {"type": "LineString", "coordinates": simplificar(t["coords"], 25.0)}})
    put("rede", {"type": "FeatureCollection", "features": feats})
    for l in b["linhas"]: put(f"linha/{l['servico']}", l)
    for s, v in b["replay"].items(): put(f"replay/{s}", v)
    for s, v in b["chegadas"].items(): put(f"chegadas/{s}", v)
    put("frota", b["frota"]); put("eventos", b["eventos"])
    return len(b["linhas"]), len(b["frota"]), len(b["eventos"])


def _fixo(chave):
    v = _fixos.get(chave)
    if v is None: raise HTTPException(404, "não encontrado")
    return Response(v, media_type="application/json", headers={"Cache-Control": "public, max-age=300"})


@router.get("/api/health")
def health(): return {"ok": True}

@router.get("/api/meta")
def meta(): return _fixo("meta")

@router.get("/api/linhas")
def linhas(): return _fixo("linhas")

@router.get("/api/rede.geojson")
def rede(): return _fixo("rede")

@router.get("/api/frota")
def frota(): return _fixo("frota")

@router.get("/api/eventos")
def eventos(): return _fixo("eventos")

@router.get("/api/linhas/{servico}")
def linha(servico: str): return _fixo(f"linha/{servico}")

@router.get("/api/linhas/{servico}/replay")
def replay(servico: str): return _fixo(f"replay/{servico}")

@router.get("/api/linhas/{servico}/chegadas")
def chegadas(servico: str): return _fixo(f"chegadas/{servico}")

@router.post("/api/clientes")
def cadastra_cliente(c: dict = Body(...)):
    _clientes.append(c); return {"ok": True, "id": len(_clientes)}

@router.get("/api/clientes")
def lista_clientes(): return _clientes
