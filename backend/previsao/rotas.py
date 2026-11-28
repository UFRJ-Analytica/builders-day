"""Recomendação de viagem A -> B (M3): linhas diretas e com uma baldeação, com os próximos ônibus.

Custo de cada opção = caminhada até o ponto + espera + tempo típico de viagem
(+ caminhada e espera da baldeação) + caminhada até B.
A espera vem dos ônibus ao vivo (modelo de chegada) ou, sem ônibus visível,
de metade do intervalo programado no GTFS.
"""
import datetime as dt, math, time
import numpy as np

from .gtfs import KX, KY, LAT0

from .modelo import Preditor, dentro_da_janela_de_treino

VEL_PE = 1.2          # m/s
FATOR_PE = 1.3        # caminho real / linha reta
RAIO_MAX = 3000       # m, decisão D7
RAIO_BALDEACAO = 250  # m entre o ponto de descida e o de embarque na baldeação
HORIZONTE_PRECISO = 20 * 60  # s, decisão D14
FUSO_RIO = dt.timezone(dt.timedelta(hours=-3))


def pe(dist_m):
    return dist_m * FATOR_PE / VEL_PE


class Planejador:
    def __init__(self, rede, extras, tempos, fonte):
        self.rede, self.ex, self.fonte = rede, extras, fonte
        self.pred = Preditor(rede, tempos)
        self._estado = (None, {}, {}, {})  # (instante, vid->estado, shape->[vid], fatores)
        self._viz = {}

    # ---------- estado da frota ----------
    def estado(self):
        T = self.fonte.agora()
        if self._estado[0] is not None and abs(T - self._estado[0]) < 20: return self._estado
        regs = self.fonte.instantaneo(); est = {}; por_shape = {}
        for vid, r in regs.items():
            e = self.pred.posicao(r, T)
            if e is None: continue
            est[vid] = e; por_shape.setdefault(e[1], []).append(vid)
        fat = {} if dentro_da_janela_de_treino(T) else self._fatores(est)
        self._estado = (T, est, por_shape, fat)
        return self._estado

    def _fatores(self, est, janela=900, prior=1800):
        real, tip = {}, {}
        for t1, s, p1, hist in est.values():
            ini = [h for h in hist if h[0] >= t1 - janela]
            if len(ini) < 2 or p1 - ini[0][1] < 300: continue
            real[s] = real.get(s, 0) + t1 - ini[0][0]
            tip[s] = tip.get(s, 0) + self.pred.tempo_em(s, p1) - self.pred.tempo_em(s, ini[0][1])
        return {s: min(max((real[s] + prior) / (tip[s] + prior), 0.7), 1.6) for s in real if tip[s] > 0}

    def proximos_onibus(self, shape, idx, n=3):
        """Próximos veículos do traçado que ainda vão passar no ponto idx: [(id_veiculo, chegada_epoch)]."""
        T, est, por_shape, fat = self.estado()
        d = self.rede.dist_pontos[shape]; out = []
        for vid in por_shape.get(shape, []):
            t1, s, p, _ = est[vid]
            if p >= d[idx] - 10: continue
            out.append((vid, max(T, t1 + fat.get(s, 1.0) * self.pred.tempo_ate(s, p, idx))))
        return sorted(out, key=lambda x: x[1])[:n]

    def trecho_lonlat(self, shape, i, j, passo_m=15):
        """Pedaço do traçado entre os pontos i e j, como [[lon, lat], ...] (para desenhar no mapa)."""
        x, y, d = self.rede.shapes[shape]; dp = self.rede.dist_pontos[shape]
        a, b = dp[i], dp[j]
        m = (d >= a) & (d <= b)
        xs = np.concatenate([[np.interp(a, d, x)], x[m], [np.interp(b, d, x)]])
        ys = np.concatenate([[np.interp(a, d, y)], y[m], [np.interp(b, d, y)]])
        lon = xs / KX - 43.2; lat = ys / KY + LAT0
        return [[round(float(o), 6), round(float(t), 6)] for o, t in zip(lon, lat)]

    def chegadas_no_ponto(self, stop_id, linhas=None, n=6):
        """Próximos ônibus (ao vivo, pelo modelo) que passam no ponto, de todas as linhas ou das escolhidas."""
        T = self.estado()[0]; out = []
        for s, i in self.ex.stop_shapes.get(stop_id, ()):
            serv = self.ex.linha.get(s, ("",))[0]
            if linhas and serv not in linhas: continue
            for v, a in self.proximos_onibus(s, i, 3):
                out.append(dict(servico=serv, veiculo=v, chegada=float(a), em_s=round(float(a - T))))
        return sorted(out, key=lambda c: c["chegada"])[:n]

    def veiculos(self, linhas=None):
        """Última posição de cada ônibus ao vivo: id, linha, lon, lat, velocidade (km/h) e rumo."""
        regs = self.fonte.instantaneo(); T = self.fonte.agora(); out = []
        for vid, r in regs.items():
            if not r or T - r[-1][0] > 600: continue
            t1, la, lo, s, _, serv = r[-1]
            if linhas and serv not in linhas: continue
            v, rumo = self.fonte.movimento.get(vid, (-1, 0.0))
            if v < 0 and len(r) >= 2:
                t0, la0, lo0 = r[-2][0], r[-2][1], r[-2][2]
                dx = (lo - lo0) * 111320 * math.cos(math.radians(la)); dy = (la - la0) * 110540
                if t1 > t0: v = round(math.hypot(dx, dy) / (t1 - t0) * 3.6)
                if dx or dy: rumo = math.degrees(math.atan2(dx, dy))
            out.append(dict(id=vid, servico=serv, lon=round(lo, 6), lat=round(la, 6), v=min(v, 90), rumo=round(rumo), t=t1))
        return out

    def intervalo(self, shape, T):
        l = dt.datetime.fromtimestamp(T, FUSO_RIO)
        return self.ex.intervalo(shape, l.weekday(), l.hour * 3600 + l.minute * 60 + l.second)

    # ---------- busca ----------
    def _vizinhos(self, stop_id):
        v = self._viz.get(stop_id)
        if v is None:
            _, la, lo = self.rede.stops[stop_id]
            v = self.ex.pontos_perto(la, lo, RAIO_BALDEACAO); self._viz[stop_id] = v
        return v

    def planeja(self, lat_a, lon_a, lat_b, lon_b, raio_m=RAIO_MAX, max_opcoes=5, linhas_preferidas=None, instante=None, linhas_evitadas=None):
        """instante: epoch da partida desejada; None = agora. Para horário futuro sem ônibus visível,
        a espera vem do intervalo programado (estimativa, decisão D1)."""
        agora = self.fonte.agora(); T = max(agora, instante or agora)
        evitar = set(map(str, linhas_evitadas or []))
        perto_a = dict(self.ex.pontos_perto(lat_a, lon_a, raio_m)[:400])
        perto_b = dict(self.ex.pontos_perto(lat_b, lon_b, raio_m)[:400])
        if not perto_a or not perto_b:
            return {"instante": T, "opcoes": [], "aviso": "Nenhum ponto de ônibus a até 3 km da origem ou do destino."}

        # Para cada traçado que passa perto de B: melhor descida a partir de cada índice (sufixo mínimo).
        fim = {}
        for sb, db in perto_b.items():
            for s, j in self.ex.stop_shapes.get(sb, ()):
                fim.setdefault(s, {})[j] = min(fim.get(s, {}).get(j, 1e18), pe(db))
        sufixo = {}
        for s, js in fim.items():
            c = self.pred.acumulado(s); n = len(c); best = np.full(n + 1, np.inf); arg = np.full(n + 1, -1)
            for k in range(n - 1, -1, -1):
                v = c[k] + js[k] if k in js else np.inf
                if v < best[k + 1]: best[k], arg[k] = v, k
                else: best[k], arg[k] = best[k + 1], arg[k + 1]
            sufixo[s] = (best, arg)

        # Embarque perto de A: melhor ponto por traçado.
        embarque = {}
        for sa, da in perto_a.items():
            for s, i in self.ex.stop_shapes.get(sa, ()):
                w = pe(da)
                if s not in embarque or w < embarque[s][1]: embarque[s] = (i, w)

        cands = []
        for s1, (i1, w1) in embarque.items():
            c1 = self.pred.acumulado(s1)
            # direto
            if s1 in sufixo:
                best, arg = sufixo[s1]
                if np.isfinite(best[i1 + 1]):
                    j = int(arg[i1 + 1])
                    cands.append(dict(pernas=[(s1, i1, j)], caminhada=[w1, fim[s1][j]], viagem=[c1[j] - c1[i1]]))
            # uma baldeação
            for k in range(i1 + 1, len(c1)):
                desce = self.rede.pontos[s1][k][1]
                for st2, dist2 in self._vizinhos(desce):
                    for s2, i2 in self.ex.stop_shapes.get(st2, ()):
                        if s2 == s1 or s2 not in sufixo: continue
                        if self.ex.linha.get(s2, ("",))[0] == self.ex.linha.get(s1, ("",))[0]: continue
                        best, arg = sufixo[s2]
                        if not np.isfinite(best[i2 + 1]): continue
                        j2 = int(arg[i2 + 1]); c2 = self.pred.acumulado(s2)
                        cands.append(dict(pernas=[(s1, i1, k), (s2, i2, j2)], caminhada=[w1, pe(dist2), fim[s2][j2]],
                                          viagem=[c1[k] - c1[i1], c2[j2] - c2[i2]]))
        # Estimativa rápida para podar antes de consultar a frota.
        for c in cands:
            c["estimado"] = sum(c["caminhada"]) + sum(c["viagem"]) + 300 * len(c["pernas"])
        cands.sort(key=lambda c: c["estimado"])
        vistos = set(); opcoes = []
        for n_pernas, limite in ((1, 8), (2, 20)):  # diretas e com baldeação têm cotas próprias
            usados = 0
            for c in cands:
                if len(c["pernas"]) != n_pernas: continue
                chave = tuple(self.ex.linha.get(p[0], ("",))[0] for p in c["pernas"])
                if chave in vistos: continue
                if evitar and any(l in evitar for l in chave): continue
                vistos.add(chave); usados += 1
                o = self._detalha(c, T)
                if o["disponivel"]: opcoes.append(o)  # sem serviço agora: fica de fora (decisão P1)
                if usados >= limite: break
        PENALIDADE_BALDEACAO = 300  # s: só troca de ônibus se ganhar mais de 5 min
        pref = set(map(str, linhas_preferidas or []))
        opcoes.sort(key=lambda o: (bool(pref) and not any(p["linha"] in pref for p in o["pernas"]),
                                   o["chegada_destino"] + PENALIDADE_BALDEACAO * o["baldeacoes"]))
        return {"instante": T, "opcoes": opcoes[:max_opcoes]}

    def _detalha(self, c, T):
        t = T; pernas = []; disponivel = True; preciso = True
        for n, (s, i, j) in enumerate(c["pernas"]):
            t += c["caminhada"][n]
            prox = [(v, a) for v, a in self.proximos_onibus(s, i, 5) if a >= t]
            h = self.intervalo(s, t)
            if prox:
                embarque = prox[0][1]; fonte = "ao_vivo"
            elif h:
                embarque = t + h / 2; fonte = "programado"
            else:
                embarque = None; fonte = "sem_servico"; disponivel = False
            if embarque is None: embarque = t
            if embarque - T > HORIZONTE_PRECISO: preciso = False
            chegada = embarque + c["viagem"][n] * self._estado[3].get(s, 1.0)
            pts = self.rede.pontos[s]; info = self.ex.linha.get(s, ("", "", ""))
            pernas.append(dict(
                linha=info[0], nome=info[1], sentido=info[2], shape_id=s,
                embarque_ponto=pts[i][2], embarque_stop_id=pts[i][1], embarque_lat=self.rede.stops[pts[i][1]][1], embarque_lon=self.rede.stops[pts[i][1]][2],
                desembarque_ponto=pts[j][2], desembarque_stop_id=pts[j][1], paradas=j - i,
                desembarque_lat=self.rede.stops[pts[j][1]][1], desembarque_lon=self.rede.stops[pts[j][1]][2],
                coords=self.trecho_lonlat(s, i, j),
                caminhada_ate_ponto_min=round(c["caminhada"][n] / 60, 1),
                proximos_onibus=[dict(veiculo=v, chegada=float(a), em_min=round(float(a - T) / 60, 1)) for v, a in prox[:3]],
                intervalo_programado_min=round(h / 60, 1) if h else None,
                origem_da_espera=fonte, embarque_previsto=float(embarque), chegada_prevista=float(chegada)))
            t = chegada
        t += c["caminhada"][-1]
        return dict(pernas=pernas, baldeacoes=len(pernas) - 1, caminhada_final_min=round(c["caminhada"][-1] / 60, 1),
                    chegada_destino=float(t), duracao_min=round(float(t - T) / 60, 1), disponivel=disponivel,
                    precisao="normal" if preciso else "baixa (ônibus a mais de 20 min)")
