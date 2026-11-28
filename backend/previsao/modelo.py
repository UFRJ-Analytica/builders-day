"""Modelo de chegada v1: posição no traçado + soma dos tempos típicos dos trechos.

Uso (arquivo de pedidos no formato do desafio):
    python -m previsao.modelo --gps exemplos/linha-629/gps.jsonl.gz \
        --pedidos exemplos/linha-629/pedidos-de-previsao.csv --tempos tempos_val.json --saida prev.csv

Regra de corte do desafio: em T só vale o registro com datetime < T e recebido
(minuto_utc) em minuto anterior a T.
"""
import argparse, os, bisect, collections, csv, gzip, json, lzma, math, datetime as dt
import numpy as np

from .gtfs import carrega_rede, projeta, xy
from . import tempos as tempos_mod


def abre(caminho):
    if caminho.endswith(".xz"): return lzma.open(caminho, "rt", encoding="utf-8")
    if caminho.endswith(".gz"): return gzip.open(caminho, "rt", encoding="utf-8")
    return open(caminho, encoding="utf-8")


def ts(s):
    return dt.datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp()


def iso(t):
    return dt.datetime.fromtimestamp(round(t), dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def le_gps(caminhos):
    """id_veiculo -> lista ordenada de (t, lat, lon, shape_id, minuto_recebido, servico)."""
    tr = collections.defaultdict(set)
    for caminho in caminhos:
        with abre(caminho) as f:
            for linha in f:
                obj = json.loads(linha); m = ts(obj["minuto_utc"])
                for r in obj["registros"]:
                    if r.get("latitude") is None or not r.get("datetime"): continue
                    t = ts(r["datetime"])
                    if t < m - 600 or t > m + 120: continue  # relógio errado ou registro antigo
                    tr[r["id_veiculo"]].add((t, r["latitude"], r["longitude"], r.get("shape_id") or "", m, r.get("servico") or ""))
    out = {}
    for v, regs in tr.items():
        lst = sorted(regs); ded = []
        for r in lst:  # mesmo veículo e mesmo datetime: fica um
            if ded and ded[-1][0] == r[0]: continue
            ded.append(r)
        out[v] = ded
    return out


def dentro_da_janela_de_treino(T):
    """Sábado entre 10h e 11h30 no Rio (13h e 14h30 UTC): onde os tempos típicos foram medidos.
    Fora dela o modelo se adapta pelo fator ao vivo da linha."""
    d = dt.datetime.fromtimestamp(T, dt.timezone.utc)
    return d.weekday() == 5 and 13 * 60 <= d.hour * 60 + d.minute <= 14 * 60 + 30


class Preditor:
    def __init__(self, rede, tempos):
        self.rede = rede
        self.trechos = tempos["trechos"]; self.vel_shape = tempos["vel_shape"]; self.vel_global = tempos["vel_global"]
        self._acum = {}; self.peso = 0.5; self.fmin = 0.7; self.fmax = 1.6
        self.modo = os.environ.get("MODO_FATOR", "linha")

    def seg(self, s, i):
        """Tempo típico (s) do trecho i -> i+1 do shape s."""
        v = self.trechos.get(f"{s}|{i}")
        if v is not None: return v[0]
        d = self.rede.dist_pontos[s]
        return (d[i + 1] - d[i]) / self.vel_shape.get(s, self.vel_global)

    def posicao(self, regs, T, janela=300):
        """Estado do veículo em T: (t_ultimo, shape, dist_no_shape) ou None. Mesmo método dos pedidos do desafio."""
        ant = [r for r in regs[max(0, bisect.bisect_left(regs, (T - 1800,)) ):bisect.bisect_left(regs, (T,))] if r[4] < T]
        if not ant or T - ant[-1][0] > janela: return None
        s = ant[-1][3]
        if not s or s not in self.rede.shapes or s not in self.rede.pontos: return None
        j = len(ant)
        while j > 0 and ant[j - 1][3] == s: j -= 1
        run = ant[j:][-40:]
        X, Y = xy([r[1] for r in run], [r[2] for r in run]); prev = None; off = 999; hist = []
        for q in range(len(run)):
            d, off = projeta(float(X[q]), float(Y[q]), self.rede.shapes[s], prev)
            if off <= 60:
                if prev is not None and d < prev - 400: hist = []  # nova volta
                prev = d; hist.append((run[q][0], d))
        if prev is None or off > 60: return None
        return run[-1][0], s, prev, hist

    def acumulado(self, s):
        """Tempo típico acumulado (s) desde o primeiro ponto do shape até cada ponto."""
        c = self._acum.get(s)
        if c is None:
            n = len(self.rede.dist_pontos[s])
            c = np.concatenate([[0.0], np.cumsum([self.seg(s, i) for i in range(n - 1)])])
            self._acum[s] = c
        return c

    def tempo_em(self, s, p):
        """Tempo típico acumulado na posição p (m) do shape s."""
        d = self.rede.dist_pontos[s]; c = self.acumulado(s)
        k = int(np.searchsorted(d, p, side="right"))
        if k == 0: return (p - d[0]) / self.vel_shape.get(s, self.vel_global)
        if k >= len(d): return c[-1] + (p - d[-1]) / self.vel_shape.get(s, self.vel_global)
        return c[k - 1] + (p - d[k - 1]) / max(d[k] - d[k - 1], 1.0) * (c[k] - c[k - 1])

    def tempo_ate(self, s, p, j):
        """Segundos de percurso típico da posição p (m no shape s) até o ponto de índice j."""
        return max(0.0, self.acumulado(s)[j] - self.tempo_em(s, p))

    def fator_ao_vivo(self, s, hist, janela=600):
        """Razão entre o tempo real e o típico no trecho que o veículo acabou de percorrer."""
        if len(hist) < 2: return 1.0
        t1, p1 = hist[-1]
        ini = [h for h in hist if h[0] >= t1 - janela][0]
        real = t1 - ini[0]; tip = self.tempo_em(s, p1) - self.tempo_em(s, ini[1])
        if real < 120 or tip < 60: return 1.0
        r = real / tip
        return min(max(1 + self.peso * (r - 1), self.fmin), self.fmax)

    def fatores_linha(self, todos, T, janela=900, prior=1800):
        """Por shape: razão (tempo real / tempo típico) dos veículos que rodaram nele nos últimos 15 min.
        É o que adapta o modelo, aprendido em sábados de manhã, ao trânsito do horário da consulta."""
        real = collections.defaultdict(float); tip = collections.defaultdict(float)
        for regs in todos.values():
            est = self.posicao(regs, T)
            if est is None: continue
            t1, s, p1, hist = est
            ini = [h for h in hist if h[0] >= t1 - janela]
            if len(ini) < 2 or p1 - ini[0][1] < 300: continue
            real[s] += t1 - ini[0][0]; tip[s] += self.tempo_em(s, p1) - self.tempo_em(s, ini[0][1])
        return {s: min(max((real[s] + prior) / (tip[s] + prior), self.fmin), self.fmax) for s in real if tip[s] > 0}

    def prever(self, regs, T, stop_ids, fatores=None):
        """Dict stop_id -> instante previsto (epoch) para os pontos à frente do veículo."""
        est = self.posicao(regs, T)
        if est is None: return {}
        t1, s, p, hist = est
        if self.modo == "veiculo": f = self.fator_ao_vivo(s, hist)
        elif self.modo == "linha" and fatores and not dentro_da_janela_de_treino(T): f = fatores.get(s, 1.0)
        else: f = 1.0
        idx = self.rede.idx_por_stop[s]; out = {}
        for sid in stop_ids:
            j = idx.get(sid)
            if j is None: continue
            out[sid] = max(T, t1 + f * self.tempo_ate(s, p, j))
        return out


def prever_arquivo(gps, pedidos, saida, tempos_nome, rede=None):
    rede = rede or carrega_rede()
    pred = Preditor(rede, tempos_mod.carrega(tempos_nome))
    regs = le_gps(gps)
    grupos = collections.defaultdict(list); linhas = []
    with open(pedidos, newline="", encoding="utf-8-sig") as f:
        for p in csv.DictReader(f):
            linhas.append(p); grupos[(p["feita_em"], p["id_veiculo"])].append(p["stop_id"])
    res = {}; fatores = {}
    for (fe, v), sids in grupos.items():
        if fe not in fatores: fatores[fe] = pred.fatores_linha(regs, ts(fe)) if pred.modo == "linha" else {}
        for sid, t in pred.prever(regs.get(v, []), ts(fe), sids, fatores[fe]).items(): res[(fe, v, sid)] = t
    with open(saida, "w", newline="", encoding="utf-8") as g:
        w = csv.writer(g); w.writerow(["feita_em", "id_veiculo", "stop_id", "chegada_prevista"])
        for p in linhas:
            t = res.get((p["feita_em"], p["id_veiculo"], p["stop_id"]))
            w.writerow([p["feita_em"], p["id_veiculo"], p["stop_id"], iso(t) if t else ""])
    return len(res), len(linhas)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--gps", nargs="+", required=True); ap.add_argument("--pedidos", required=True)
    ap.add_argument("--saida", required=True); ap.add_argument("--tempos", default="tempos.json")
    a = ap.parse_args()
    n, tot = prever_arquivo(a.gps, a.pedidos, a.saida, a.tempos)
    print(f"{n} de {tot} pedidos previstos -> {a.saida}")
