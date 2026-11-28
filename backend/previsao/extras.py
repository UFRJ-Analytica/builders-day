"""Índices auxiliares do GTFS para rotas e dados ao vivo (cache em extras.pkl).

- trip_shape: trip_id -> shape_id (liga o GTFS-RT ao traçado)
- rota_dir_shapes: (route_id, direction_id) -> [shape_id]
- linha: shape_id -> (servico, nome_longo, destino)
- freq: shape_id -> [(dias_da_semana, inicio_s, fim_s, intervalo_s)] de frequencies.txt
- stop_shapes: stop_id -> [(shape_id, indice_no_shape)]
"""
import collections, csv, io, os, pickle, zipfile
import numpy as np

from .config import GTFS_ZIP, CACHE_DIR
from .gtfs import xy

DIAS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def _hms(s):
    h, m, x = s.split(":"); return int(h) * 3600 + int(m) * 60 + int(x)


def _constroi(rede, caminho):
    z = zipfile.ZipFile(caminho)
    rd = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8-sig"))
    rotas = {r["route_id"]: (r["route_short_name"], r["route_long_name"]) for r in rd("routes.txt")}
    dias_serv = {r["service_id"]: tuple(i for i, d in enumerate(DIAS) if r[d] == "1") for r in rd("calendar.txt")}
    trip_shape = {}; trip_serv = {}; rota_dir = collections.defaultdict(set); linha = {}
    for r in rd("trips.txt"):
        s = r["shape_id"]; trip_shape[r["trip_id"]] = s; trip_serv[r["trip_id"]] = r["service_id"]
        rota_dir[(r["route_id"], r["direction_id"])].add(s)
        if s not in linha:
            curto, longo = rotas.get(r["route_id"], (r["trip_short_name"], ""))
            linha[s] = (curto or r["trip_short_name"], longo, r["trip_headsign"])
    freq = collections.defaultdict(set)
    for r in rd("frequencies.txt"):
        t = r["trip_id"]; s = trip_shape.get(t)
        if not s: continue
        freq[s].add((dias_serv.get(trip_serv[t], ()), _hms(r["start_time"]), _hms(r["end_time"]), int(r["headway_secs"])))
    stop_shapes = collections.defaultdict(list)
    for s, pts in rede.pontos.items():
        for i, p in enumerate(pts): stop_shapes[p[1]].append((s, i))
    return dict(trip_shape=trip_shape, rota_dir_shapes={k: sorted(v) for k, v in rota_dir.items()}, linha=linha,
                freq={k: sorted(v) for k, v in freq.items()}, stop_shapes=dict(stop_shapes))


class Extras:
    def __init__(self, rede, d):
        self.rede = rede; self.__dict__.update(d)
        ids = [s for s in rede.stops if s in self.stop_shapes]
        self.stop_ids = np.array(ids)
        lat = np.array([rede.stops[s][1] for s in ids]); lon = np.array([rede.stops[s][2] for s in ids])
        self.stop_x, self.stop_y = xy(lat, lon)

    def pontos_perto(self, lat, lon, raio_m):
        """[(stop_id, distancia_m)] dos pontos atendidos por algum traçado, do mais perto ao mais longe."""
        px, py = xy(lat, lon); d = np.hypot(self.stop_x - px, self.stop_y - py)
        idx = np.flatnonzero(d <= raio_m); idx = idx[np.argsort(d[idx])]
        return [(str(self.stop_ids[i]), float(d[i])) for i in idx]

    def intervalo(self, shape, dia_semana, seg_do_dia):
        """Intervalo programado (s) do traçado no dia da semana (0=segunda) e hora, ou None."""
        melhor = None
        for dias, ini, fim, h in self.freq.get(shape, ()):
            if dia_semana in dias or (seg_do_dia + 86400 < fim and (dia_semana - 1) % 7 in dias):
                t = seg_do_dia if dia_semana in dias else seg_do_dia + 86400
                if ini <= t < fim and (melhor is None or h < melhor): melhor = h
        return melhor


def carrega_extras(rede, caminho=GTFS_ZIP):
    cache = os.path.join(CACHE_DIR, "extras.pkl")
    if os.path.exists(cache) and os.path.getmtime(cache) > os.path.getmtime(caminho):
        with open(cache, "rb") as f: return Extras(rede, pickle.load(f))
    d = _constroi(rede, caminho)
    os.makedirs(CACHE_DIR, exist_ok=True)
    with open(cache, "wb") as f: pickle.dump(d, f)
    return Extras(rede, d)
