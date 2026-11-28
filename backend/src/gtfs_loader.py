#!/usr/bin/env python3
"""Carregamento e indexação de dados do GTFS da SMTR."""
import csv
import io
import zipfile
import datetime as dt
import collections
import numpy as np

LAT0 = -22.9
KX = 111320 * np.cos(np.radians(LAT0))
KY = 110540

def xy(lat, lon):
    """Converte coordenadas WGS84 (lat, lon) em coordenadas planas locais (metros)."""
    return (np.asarray(lon, float) + 43.2) * KX, (np.asarray(lat, float) - LAT0) * KY

def ts(s):
    """Converte ISO 8601 UTC string para timestamp Unix float."""
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()

def iso(t):
    """Converte timestamp Unix float para ISO 8601 UTC string."""
    return dt.datetime.fromtimestamp(round(t), dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

class GTFSLoader:
    def __init__(self, gtfs_path, day="saturday"):
        self.gtfs_path = gtfs_path
        self.day = day
        self.stops = {}          # stop_id -> (stop_name, lat, lon)
        self.seq = collections.defaultdict(list)     # shape_id -> [(seq, stop_id), ...]
        self.shapes = {}         # shape_id -> (x, y, d)
        self.info_shape = {}     # shape_id -> (servico, route_id, direction_id, trip_headsign)
        self.frequencies = collections.defaultdict(list) # shape_id -> list of dicts
        self.terminals = {}      # shape_id -> (stop_id, stop_name, lat, lon)
        self._cache_pts = {}
        self._load()

    def _load(self):
        z = zipfile.ZipFile(self.gtfs_path)
        rd = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8-sig"))

        # 1. Stops
        for r in rd("stops.txt"):
            self.stops[r["stop_id"]] = (r["stop_name"], float(r["stop_lat"]), float(r["stop_lon"]))

        # 2. Calendar
        valid_services = {c["service_id"] for c in rd("calendar.txt") if c.get(self.day) == "1"}

        # 3. Trips
        trip_por_shape = {}
        trip_info = {}
        for r in rd("trips.txt"):
            sid = r["shape_id"]
            tid = r["trip_id"]
            trip_info[tid] = r
            if sid not in trip_por_shape or r["service_id"] in valid_services:
                trip_por_shape[sid] = tid
                self.info_shape[sid] = (r["trip_short_name"], r["route_id"], r["direction_id"], r["trip_headsign"])

        # 4. Stop times
        alvo = {t: s for s, t in trip_por_shape.items()}
        for r in rd("stop_times.txt"):
            s = alvo.get(r["trip_id"])
            if s:
                self.seq[s].append((int(r["stop_sequence"]), r["stop_id"]))

        for s in self.seq:
            self.seq[s].sort(key=lambda x: x[0])
            if self.seq[s]:
                first_stop_id = self.seq[s][0][1]
                if first_stop_id in self.stops:
                    nome, la, lo = self.stops[first_stop_id]
                    self.terminals[s] = (first_stop_id, nome, la, lo)

        # 5. Shapes
        pts = collections.defaultdict(list)
        for r in rd("shapes.txt"):
            pts[r["shape_id"]].append((int(r["shape_pt_sequence"]), float(r["shape_pt_lat"]), float(r["shape_pt_lon"])))

        for s, p in pts.items():
            p.sort(key=lambda x: x[0])
            a = np.array([(q[1], q[2]) for q in p])
            x, y = xy(a[:, 0], a[:, 1])
            d = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(y)))])
            self.shapes[s] = (x, y, d)

        # 6. Frequencies
        for r in rd("frequencies.txt"):
            tid = r["trip_id"]
            t = trip_info.get(tid)
            if not t: continue
            s = t["shape_id"]
            is_valid_day = (t["service_id"] in valid_services)
            self.frequencies[s].append({
                "trip_id": tid,
                "service_id": t["service_id"],
                "valid_day": is_valid_day,
                "start_time": r["start_time"],
                "end_time": r["end_time"],
                "headway_secs": int(r["headway_secs"]),
                "servico": t["trip_short_name"]
            })

    def projeta(self, px, py, shape_id, prev=None, janela=(-150, 2500)):
        """Projeta coordenadas (px, py) planas no traçado do shape_id.
        Retorna (dist_ao_longo_do_shape, afastamento_perpendicular).
        """
        if shape_id not in self.shapes:
            return None, 9999.0
        shp = self.shapes[shape_id]
        x, y, d = shp
        ax, ay, bx, by = x[:-1], y[:-1], x[1:], y[1:]
        vx, vy = bx - ax, by - ay
        L2 = vx * vx + vy * vy
        L2[L2 == 0] = 1e-9
        t = np.clip(((px - ax) * vx + (py - ay) * vy) / L2, 0, 1)
        qx, qy = ax + t * vx, ay + t * vy
        off = np.hypot(px - qx, py - qy)
        along = d[:-1] + t * np.sqrt(L2)
        if prev is not None:
            m = (along >= prev + janela[0]) & (along <= prev + janela[1])
            if m.any() and off[m].min() <= 60:
                i = np.flatnonzero(m)[np.argmin(off[m])]
                return along[i], off[i]
        i = int(np.argmin(off))
        return along[i], off[i]

    def pontos_no_shape(self, shape_id):
        """Retorna lista de pontos ordenados no shape: [(seq, stop_id, nome, dist_no_shape), ...]"""
        if shape_id in self._cache_pts:
            return self._cache_pts[shape_id]
        if shape_id not in self.shapes or shape_id not in self.seq:
            return []
        out = []
        prev = None
        for n, sid in sorted(self.seq[shape_id]):
            if sid not in self.stops: continue
            nome, la, lo = self.stops[sid]
            px, py = xy(la, lo)
            dist, off = self.projeta(float(px), float(py), shape_id, prev, janela=(-50, 6000))
            if off > 80: continue
            if prev is not None and dist <= prev: continue
            out.append((n, sid, nome, dist))
            prev = dist
        self._cache_pts[shape_id] = out
        return out

    def get_planned_headway(self, shape_id, timestamp_utc, default_sec=600):
        """Retorna o headway planejado em segundos para o horário UTC fornecido (convertendo para Rio UTC-3)."""
        dt_rio = dt.datetime.fromtimestamp(timestamp_utc, dt.timezone(dt.timedelta(hours=-3)))
        hora_str = dt_rio.strftime("%H:%M:%S")
        freqs = self.frequencies.get(shape_id, [])
        valid_day_freqs = [f for f in freqs if f["valid_day"]] or freqs
        for f in valid_day_freqs:
            if f["start_time"] <= hora_str < f["end_time"]:
                return f["headway_secs"]
        return default_sec
