"""Roda o modelo nos 5 exemplos resolvidos e mede com o avaliador oficial do desafio.

    python -m previsao.validar [tempos_val.json]

Os exemplos são de 21/11, então a validação honesta usa tempos aprendidos só em 07/11 e 14/11.
"""
import importlib.util, os, sys, csv, statistics

from .config import MOBILIDADE_DIR, CACHE_DIR
from .gtfs import carrega_rede
from .modelo import prever_arquivo, ts

LINHAS = ["629", "557", "483", "867", "863"]
BASELINE = {"629": 45.2, "557": 38.3, "483": 26.1, "867": 46.9, "863": 42.6}


def avaliador():
    spec = importlib.util.spec_from_file_location("avaliar", os.path.join(MOBILIDADE_DIR, "scripts", "avaliar_previsao.py"))
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m


def mede(av, previsoes, pedidos, chegadas):
    res, _, _ = av.avalia(previsoes, av.carrega_chegadas(chegadas), pedidos)
    r = av.resumo(res)
    return r["nota"], r["n"], r["mediana"], res


def main():
    nome = sys.argv[1] if len(sys.argv) > 1 else "tempos_val.json"
    av = avaliador(); rede = carrega_rede(); tot_ok = tot_n = 0
    os.makedirs(CACHE_DIR, exist_ok=True)
    print(f"{'linha':>6} {'n':>6} {'modelo':>8} {'baseline':>9} {'mediana':>8}  <5min  5-10  10-20")
    for ln in LINHAS:
        d = os.path.join(MOBILIDADE_DIR, "exemplos", f"linha-{ln}")
        saida = os.path.join(CACHE_DIR, f"prev-{ln}.csv")
        prever_arquivo([os.path.join(d, "gps.jsonl.gz")], os.path.join(d, "pedidos-de-previsao.csv"), saida, nome, rede)
        pct, n, med, res = mede(av, saida, os.path.join(d, "pedidos-de-previsao.csv"), os.path.join(d, "chegadas-observadas.csv"))
        faixas = []
        for lo, hi in [(0, 5), (5, 10), (10, 1e9)]:
            sub = [e for h, e in res if lo < h <= hi]
            faixas.append(100 * sum(1 for e in sub if e is not None and e <= 2) / len(sub) if sub else float("nan"))
        tot_ok += pct * n / 100; tot_n += n
        print(f"{ln:>6} {n:>6} {pct:>7.1f}% {BASELINE[ln]:>8.1f}% {med:>7.2f}m  " + "  ".join(f"{x:4.0f}%" for x in faixas))
    print(f"{'total':>6} {tot_n:>6} {100 * tot_ok / tot_n:>7.1f}%")


if __name__ == "__main__":
    main()
