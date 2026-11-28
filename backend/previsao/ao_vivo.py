"""Posições ao vivo dos ônibus, guardadas em memória para o modelo de chegada.

Fonte: feed GTFS-Realtime de posições da SMTR (dados.mobilidade.rio), que traz trip_id e
route_id. O trip_id liga ao shape_id pelo trips.txt; quando ele não existe no GTFS, o traçado
é escolhido entre os da mesma rota e sentido pelo que passa mais perto da posição.

Também aceita replay de um arquivo .jsonl(.gz/.xz) no formato do desafio, com horário simulado.
"""
import collections, threading, time, urllib.request

from .gtfs import projeta, xy
from .modelo import le_gps

URL_GTFS_RT = "https://dados.mobilidade.rio/gtfs/realtime/onibus/vehicle-positions"
JANELA_S = 30 * 60


class FonteAoVivo:
    """Mantém id_veiculo -> lista de (t, lat, lon, shape_id, recebido_em, servico), como modelo.le_gps."""

    def __init__(self, rede, extras, intervalo_s=30):
        self.rede, self.extras, self.intervalo_s = rede, extras, intervalo_s
        self.regs = collections.defaultdict(list); self.trava = threading.Lock()
        self.ultima_atualizacao = None; self.ultimo_erro = None; self.replay = None
        self.movimento = {}  # id_veiculo -> (velocidade km/h, rumo graus) informados pelo GTFS-RT

    # ---------- ao vivo ----------
    def _shape_do_veiculo(self, trip_id, route_id, direction_id, lat, lon):
        s = self.extras.trip_shape.get(trip_id)
        if s and s in self.rede.pontos: return s
        cands = [c for c in self.extras.rota_dir_shapes.get((route_id, str(direction_id)), []) if c in self.rede.pontos]
        if not cands: return ""
        px, py = xy(lat, lon); melhor = min(cands, key=lambda c: projeta(float(px), float(py), self.rede.shapes[c])[1])
        return melhor

    def atualiza(self):
        from google.transit import gtfs_realtime_pb2
        req = urllib.request.Request(URL_GTFS_RT, headers={"User-Agent": "monitor-mobilidade/1.0"})
        with urllib.request.urlopen(req, timeout=30) as r: dados = r.read()
        feed = gtfs_realtime_pb2.FeedMessage(); feed.ParseFromString(dados)
        agora = time.time(); novos = {}
        for e in feed.entity:
            if not e.HasField("vehicle"): continue
            v = e.vehicle; vid = v.vehicle.id or e.id
            t = float(v.timestamp or agora)
            if t < agora - 600 or t > agora + 120: continue  # relógio errado ou registro antigo
            lat, lon = v.position.latitude, v.position.longitude
            if not lat: continue
            s = self._shape_do_veiculo(v.trip.trip_id, v.trip.route_id, v.trip.direction_id, lat, lon)
            serv = self.extras.linha.get(s, ("",))[0] if s else ""
            novos[vid] = (t, lat, lon, s, t, serv)
            if v.position.HasField("speed"):
                self.movimento[vid] = (round(v.position.speed * 3.6), round(v.position.bearing))
        with self.trava:
            for vid, r in novos.items():
                lst = self.regs[vid]
                if not lst or lst[-1][0] < r[0]: lst.append(r)
            corte = agora - JANELA_S
            for vid in list(self.regs):
                self.regs[vid] = [r for r in self.regs[vid] if r[0] >= corte]
                if not self.regs[vid]: del self.regs[vid]
        self.ultima_atualizacao = agora
        return len(novos)

    def inicia(self):
        def laco():
            while True:
                try: self.atualiza(); self.ultimo_erro = None
                except Exception as e: self.ultimo_erro = str(e)
                time.sleep(self.intervalo_s)
        threading.Thread(target=laco, daemon=True).start()

    # ---------- replay ----------
    def carrega_replay(self, caminhos, inicio_simulado):
        """Usa um arquivo de GPS gravado; o horário simulado começa em inicio_simulado (epoch) e anda com o relógio."""
        with self.trava:
            self.regs = collections.defaultdict(list, le_gps(caminhos))
        self.replay = (inicio_simulado, time.time())

    # ---------- consulta ----------
    def agora(self):
        """Instante atual, real ou simulado (replay)."""
        if self.replay: return self.replay[0] + (time.time() - self.replay[1])
        return time.time()

    def instantaneo(self):
        with self.trava: return {k: list(v) for k, v in self.regs.items()}
