#!/usr/bin/env python3
"""Módulo de limpeza e saneamento dos dados de GPS baseado em DADOS.md."""
import json
import gzip
import lzma
from .gtfs_loader import ts

LAT_MIN, LAT_MAX = -23.15, -22.70
LON_MIN, LON_MAX = -43.85, -43.10

def abre_gps(caminho):
    """Abre arquivo GPS com suporte a .xz, .gz ou texto puro .jsonl."""
    if caminho.endswith(".xz"):
        return lzma.open(caminho, "rt", encoding="utf-8")
    if caminho.endswith(".gz"):
        return gzip.open(caminho, "rt", encoding="utf-8")
    return open(caminho, "r", encoding="utf-8")

def iter_minutos_gps(caminho):
    """Gera bloco a bloco de minuto_utc com os registros saneados."""
    with abre_gps(caminho) as f:
        while True:
            try:
                linha = f.readline()
            except EOFError:
                break
            if not linha:
                break
            linha = linha.strip()
            if not linha:
                continue
            try:
                obj = json.loads(linha)
            except Exception:
                continue

            minuto_utc = obj.get("minuto_utc")
            if not minuto_utc:
                continue
            m_ts = ts(minuto_utc)

            registros_validos = []
            vistos = set()

            for r in obj.get("registros", []):
                vid = r.get("id_veiculo")
                dt_str = r.get("datetime")
                lat = r.get("latitude")
                lon = r.get("longitude")

                if not vid or not dt_str or lat is None or lon is None:
                    continue

                # Deduplicação
                chave = (vid, dt_str)
                if chave in vistos:
                    continue
                vistos.add(chave)

                # Coordenadas válidas
                try:
                    lat_f = float(lat)
                    lon_f = float(lon)
                except (ValueError, TypeError):
                    continue
                if not (LAT_MIN <= lat_f <= LAT_MAX and LON_MIN <= lon_f <= LON_MAX):
                    continue

                # Sincronismo do relógio
                try:
                    r_ts = ts(dt_str)
                except Exception:
                    continue

                diff_relogio = abs(r_ts - m_ts)
                if r_ts < m_ts - 600 or r_ts > m_ts + 120:
                    continue

                # Velocidade plausível
                vel = r.get("velocidade")
                if vel is not None:
                    try:
                        vel = float(vel)
                        if vel > 120.0 or vel < 0.0:
                            vel = None
                    except (ValueError, TypeError):
                        vel = None

                registros_validos.append({
                    "id_veiculo": str(vid).strip(),
                    "servico": str(r.get("servico") or "").strip(),
                    "sentido": str(r.get("sentido") or "").strip(),
                    "modo": str(r.get("modo") or "onibus").strip(),
                    "shape_id": str(r.get("shape_id") or "").strip(),
                    "latitude": lat_f,
                    "longitude": lon_f,
                    "velocidade": vel,
                    "datetime": dt_str,
                    "timestamp": r_ts,
                    "minuto_utc": minuto_utc,
                    "minuto_ts": m_ts,
                    "clock_diff": diff_relogio
                })

            yield minuto_utc, m_ts, registros_validos
