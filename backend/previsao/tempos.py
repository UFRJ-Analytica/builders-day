"""Tempos típicos por trecho, aprendidos das chegadas observadas do histórico.

Trecho = par de pontos consecutivos no traçado (shape_id, i) -> (shape_id, i+1).
O tempo do trecho inclui o tempo parado no ponto i, porque vem de chegada a chegada.
"""
import collections, csv, gzip, json, os, statistics, datetime as dt

from .config import MOBILIDADE_DIR, MODELO_DIR

ESTAT = statistics.mean
DIAS = ["2026-11-07", "2026-11-14", "2026-11-21"]


def arquivo_chegadas(dia):
    return os.path.join(MOBILIDADE_DIR, "historico", f"chegadas-observadas-{dia}.csv.gz")


def ts(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def aprende(rede, dias, saida=None):
    """Devolve {"trechos": {"shape|i": mediana_s}, "vel_shape": {shape: m/s}, "vel_global": m/s}."""
    amostras = collections.defaultdict(list)
    for dia in dias:
        por_veic = collections.defaultdict(list)
        with gzip.open(arquivo_chegadas(dia), "rt", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                s = r["shape_id"]; ix = rede.idx_por_seq.get(s, {}).get(int(r["stop_sequence"]))
                if ix is None: continue
                por_veic[(r["id_veiculo"], s)].append((ts(r["chegada_observada"]), ix))
        for (v, s), lst in por_veic.items():
            lst.sort()
            for (t0, i0), (t1, i1) in zip(lst, lst[1:]):
                if i1 == i0 + 1 and 0 < t1 - t0 <= 900:
                    amostras[(s, i0)].append(t1 - t0)
    trechos = {}; dist_t = collections.defaultdict(float); tempo_t = collections.defaultdict(float)
    for (s, i), xs in amostras.items():
        med = ESTAT(xs); trechos[f"{s}|{i}"] = (med, len(xs))
        d = rede.dist_pontos[s][i + 1] - rede.dist_pontos[s][i]
        dist_t[s] += d; tempo_t[s] += med
    vel_shape = {s: dist_t[s] / tempo_t[s] for s in dist_t if tempo_t[s] > 0}
    vel_global = sum(dist_t.values()) / sum(tempo_t.values())
    modelo = {"dias": dias, "trechos": trechos, "vel_shape": vel_shape, "vel_global": vel_global}
    if saida:
        os.makedirs(os.path.dirname(saida), exist_ok=True)
        with open(saida, "w") as f: json.dump(modelo, f)
    return modelo


def carrega(nome):
    with open(os.path.join(MODELO_DIR, nome)) as f: return json.load(f)


if __name__ == "__main__":
    import sys
    from .gtfs import carrega_rede
    dias = sys.argv[1].split(",") if len(sys.argv) > 1 else DIAS
    nome = sys.argv[2] if len(sys.argv) > 2 else "tempos.json"
    m = aprende(carrega_rede(), dias, os.path.join(MODELO_DIR, nome))
    print(len(m["trechos"]), "trechos,", len(m["vel_shape"]), "shapes, vel global", round(m["vel_global"] * 3.6, 1), "km/h")
