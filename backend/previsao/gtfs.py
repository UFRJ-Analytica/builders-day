"""Leitura do GTFS e projeção sobre o traçado.

As funções de projeção seguem o mesmo método de scripts/chegadas_observadas.py do
material do desafio, para que a posição calculada aqui bata com a usada no gabarito.
O resultado processado fica em cache (pickle) porque o zip tem ~100 MB descompactado.
"""
import collections, csv, io, os, pickle, zipfile
import numpy as np

from .config import GTFS_ZIP, CACHE_DIR

LAT0 = -22.9
KX = 111320 * np.cos(np.radians(LAT0)); KY = 110540


def xy(lat, lon):
    return (np.asarray(lon, float) + 43.2) * KX, (np.asarray(lat, float) - LAT0) * KY


def projeta(px, py, shp, prev=None, janela=(-150, 2500)):
    """Distância ao longo do shape do ponto mais próximo. Devolve (dist, afastamento)."""
    x, y, d = shp
    ax, ay, bx, by = x[:-1], y[:-1], x[1:], y[1:]
    vx, vy = bx - ax, by - ay; L2 = vx * vx + vy * vy; L2[L2 == 0] = 1e-9
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / L2, 0, 1)
    qx, qy = ax + t * vx, ay + t * vy
    off = np.hypot(px - qx, py - qy); along = d[:-1] + t * np.sqrt(L2)
    if prev is not None:
        m = (along >= prev + janela[0]) & (along <= prev + janela[1])
        if m.any() and off[m].min() <= 60:
            i = np.flatnonzero(m)[np.argmin(off[m])]; return float(along[i]), float(off[i])
    i = int(np.argmin(off)); return float(along[i]), float(off[i])


def _pontos_no_shape(seq, stops, shp):
    out = []; prev = None
    for n, sid in sorted(seq):
        if sid not in stops: continue
        nome, la, lo = stops[sid]; px, py = xy(la, lo)
        dist, off = projeta(float(px), float(py), shp, prev, janela=(-50, 6000))
        if off > 80: continue
        if prev is not None and dist <= prev: continue
        out.append((n, sid, nome, dist)); prev = dist
    return out


class Rede:
    """stops: stop_id -> (nome, lat, lon)
    shapes: shape_id -> (x, y, dist_acumulada)
    pontos: shape_id -> lista [(stop_sequence, stop_id, nome, dist_no_shape)] na ordem do traçado
    info: shape_id -> (servico, route_id, direction_id, destino)"""

    def __init__(self, stops, shapes, pontos, info):
        self.stops, self.shapes, self.pontos, self.info = stops, shapes, pontos, info
        self.idx_por_seq = {s: {p[0]: i for i, p in enumerate(pts)} for s, pts in pontos.items()}
        self.idx_por_stop = {s: {p[1]: i for i, p in enumerate(pts)} for s, pts in pontos.items()}
        self.dist_pontos = {s: np.array([p[3] for p in pts]) for s, pts in pontos.items()}


def _carrega_zip(caminho):
    z = zipfile.ZipFile(caminho)
    rd = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8-sig"))
    stops = {r["stop_id"]: (r["stop_name"], float(r["stop_lat"]), float(r["stop_lon"])) for r in rd("stops.txt")}
    trip_por_shape = {}; info = {}
    for r in rd("trips.txt"):
        trip_por_shape.setdefault(r["shape_id"], r["trip_id"])
        info.setdefault(r["shape_id"], (r["trip_short_name"], r["route_id"], r["direction_id"], r["trip_headsign"]))
    alvo = {t: s for s, t in trip_por_shape.items()}
    seq = collections.defaultdict(list)
    for r in rd("stop_times.txt"):
        s = alvo.get(r["trip_id"])
        if s: seq[s].append((int(r["stop_sequence"]), r["stop_id"]))
    pts = collections.defaultdict(list)
    for r in rd("shapes.txt"):
        pts[r["shape_id"]].append((int(r["shape_pt_sequence"]), float(r["shape_pt_lat"]), float(r["shape_pt_lon"])))
    shapes = {}
    for s, p in pts.items():
        p.sort(); a = np.array([(q[1], q[2]) for q in p]); x, y = xy(a[:, 0], a[:, 1])
        d = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(y)))])
        shapes[s] = (x, y, d)
    pontos = {s: _pontos_no_shape(seq[s], stops, shapes[s]) for s in shapes if s in seq}
    return stops, shapes, pontos, info


def carrega_rede(caminho=GTFS_ZIP):
    cache = os.path.join(CACHE_DIR, "rede.pkl")
    if os.path.exists(cache) and os.path.getmtime(cache) > os.path.getmtime(caminho):
        with open(cache, "rb") as f: return Rede(*pickle.load(f))
    dados = _carrega_zip(caminho)
    os.makedirs(CACHE_DIR, exist_ok=True)
    with open(cache, "wb") as f: pickle.dump(dados, f)
    return Rede(*dados)
