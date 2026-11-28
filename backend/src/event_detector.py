#!/usr/bin/env python3
"""Motor central de detecção de eventos operacionais para a SMTR (Nível 2).
Utiliza parâmetros e valores de confiança explícitos, auditáveis e configuráveis.
"""
import collections
import datetime as dt
import numpy as np
from .gtfs_loader import xy, ts, iso
from .config import carregar_parametros
from .confidence import ConfidenceEngine

class EventDetector:
    def __init__(self, gtfs, config=None, modelo_detector="detector-regras-mobilidade-v1"):
        self.gtfs = gtfs
        self.config = config or carregar_parametros()
        self.modelo_detector = modelo_detector
        self.conf_engine = ConfidenceEngine(self.config)

        # Histórico de passagens: (shape_id, stop_id) -> list of (t_arr, vid, clock_diff)
        self.passagens_por_ponto = collections.defaultdict(list)

        # Estado dos veículos
        self.veiculos_estado = {}

        # Partidas registradas por terminal: shape_id -> list of (t_dep, vid)
        self.partidas_terminal = collections.defaultdict(list)

        # Cooldown de emissão
        self.cooldown_eventos = {}

        # Lista consolidada de eventos
        self.eventos = []
        self._counter = 1

    def _proximo_id(self):
        eid = f"ev-{self._counter:04d}"
        self._counter += 1
        return eid

    def processar_minuto(self, minuto_utc, m_ts, registros):
        """Processa um bloco de registros correspondente a 1 minuto de dados."""
        por_veiculo = collections.defaultdict(list)
        for r in registros:
            por_veiculo[r["id_veiculo"]].append(r)

        for vid, regs in por_veiculo.items():
            regs.sort(key=lambda x: x["timestamp"])
            if vid not in self.veiculos_estado:
                self.veiculos_estado[vid] = {
                    "shape_id": "",
                    "servico": "",
                    "last_pings": collections.deque(maxlen=20),
                    "desvio_buffer": [],
                    "ultimo_ponto_passado": None,
                    "terminal_ts_entrada": None,
                    "retencao_inicio": None,
                    "ultimo_evento_desvio_ts": 0,
                    "ultimo_evento_atraso_ts": 0
                }
            st = self.veiculos_estado[vid]

            shapes_neste_minuto = [r["shape_id"] for r in regs if r["shape_id"]]
            if shapes_neste_minuto:
                st["shape_id"] = shapes_neste_minuto[-1]
            if not st["servico"]:
                for r in regs:
                    if r["servico"]:
                        st["servico"] = r["servico"]
                        break

            shape_id = st["shape_id"]
            servico = st["servico"] or (self.gtfs.info_shape.get(shape_id, ("desconhecido",))[0] if shape_id else "desconhecido")
            destino = self.gtfs.info_shape.get(shape_id, ("", "", "", ""))[3]

            for r in regs:
                t = r["timestamp"]
                lat, lon = r["latitude"], r["longitude"]
                vel = r["velocidade"] if r["velocidade"] is not None else 15.0
                px, py = xy(lat, lon)

                if shape_id and shape_id in self.gtfs.shapes:
                    pts_shape = self.gtfs.pontos_no_shape(shape_id)
                    prev_dist = st["last_pings"][-1]["dist"] if st["last_pings"] else None
                    dist, off = self.gtfs.projeta(float(px), float(py), shape_id, prev_dist)

                    ping_info = {
                        "t": t, "lat": lat, "lon": lon, "vel": vel,
                        "dist": dist, "off": off, "clock_diff": r["clock_diff"]
                    }

                    # Interpolação de passagens por pontos no traçado
                    if st["last_pings"]:
                        prev_ping = st["last_pings"][-1]
                        dt_ping = t - prev_ping["t"]
                        dd_ping = dist - prev_ping["dist"]
                        buf_tol = self.config["desvio"].get("buffer_tolerancia_m", 60.0)

                        if 0 < dt_ping <= 90 and 0 < dd_ping <= 1500 and off <= buf_tol and prev_ping["off"] <= buf_tol:
                            for seq_n, sid, nome_ponto, d_ponto in pts_shape:
                                if prev_ping["dist"] < d_ponto <= dist:
                                    frac = (d_ponto - prev_ping["dist"]) / dd_ping
                                    t_passagem = prev_ping["t"] + frac * dt_ping
                                    self._registrar_passagem(
                                        shape_id, sid, nome_ponto, servico, destino,
                                        vid, t_passagem, r["clock_diff"]
                                    )

                    st["last_pings"].append(ping_info)

                    # Avaliação dos 3 eventos de veículo
                    self._avaliar_desvio(vid, servico, shape_id, ping_info, st, m_ts)
                    self._avaliar_atraso(vid, servico, shape_id, destino, ping_info, st, m_ts)
                    self._avaliar_terminal_veiculo(vid, servico, shape_id, ping_info, st, m_ts)

                else:
                    st["last_pings"].append({
                        "t": t, "lat": lat, "lon": lon, "vel": vel,
                        "dist": 0, "off": 9999.0, "clock_diff": r["clock_diff"]
                    })

        self._avaliar_buracos_de_despacho(m_ts)

    def _registrar_passagem(self, shape_id, stop_id, stop_name, servico, destino, vid, t_passagem, clock_diff):
        """Registra a passagem interpolada de um veículo por um ponto e avalia Comboio e Buraco."""
        chave = (shape_id, stop_id)
        historico = self.passagens_por_ponto[chave]

        if historico:
            t_anterior, vid_ant, clock_ant = historico[-1]

            if vid == vid_ant and (t_passagem - t_anterior) < 60:
                return

            intervalo_sec = t_passagem - t_anterior

            # 1. COMBOIO (parâmetros e confiança configuráveis)
            cfg_c = self.config["comboio"]
            max_headway = cfg_c.get("max_headway_sec", 120)
            cooldown_c = cfg_c.get("cooldown_sec", 300)

            if 0 < intervalo_sec < max_headway and vid != vid_ant:
                cd_key = ("comboio", servico, stop_id, vid)
                if (t_passagem - self.cooldown_eventos.get(cd_key, 0)) > cooldown_c:
                    conf = self.conf_engine.confianca_comboio(
                        intervalo_sec, num_pings=3, has_valid_shape=True, clock_diff=clock_diff
                    )
                    desc = f"Dois veículos da linha {servico} com {int(intervalo_sec)} s de diferença no ponto {stop_name}."
                    evid = (f"gps.jsonl: passagens de {vid_ant} às {iso(t_anterior)} e {vid} às {iso(t_passagem)} "
                            f"neste ponto | medido={int(intervalo_sec)}s; limiar_comboio={max_headway}s")
                    self.eventos.append({
                        "id_evento": self._proximo_id(),
                        "detectado_em": iso(t_passagem),
                        "tipo": "comboio",
                        "servico": servico,
                        "id_veiculo": vid,
                        "stop_id": stop_id,
                        "descricao": desc,
                        "evidencia": evid,
                        "confianca": conf,
                        "modelo_detector": self.modelo_detector
                    })
                    self.cooldown_eventos[cd_key] = t_passagem

            # 2. BURACO DE INTERVALO (parâmetros e confiança configuráveis)
            cfg_b = self.config["buraco"]
            fator_med = cfg_b.get("fator_mediana", 2.0)
            fator_plan = cfg_b.get("fator_planejado", 1.8)
            piso_abs = cfg_b.get("min_intervalo_absoluto_sec", 720)
            tam_janela = cfg_b.get("tamanho_janela_passagens", 10)
            cooldown_b = cfg_b.get("cooldown_sec", 600)

            h_plan = self.gtfs.get_planned_headway(shape_id, t_passagem, default_sec=600)
            headways_recentes = [
                historico[i][0] - historico[i-1][0]
                for i in range(max(1, len(historico) - tam_janela), len(historico))
                if (historico[i][0] - historico[i-1][0]) > 0
            ]
            h_med = float(np.median(headways_recentes)) if len(headways_recentes) >= 3 else float(h_plan)

            limiar_buraco = max(fator_med * h_med, fator_plan * h_plan, float(piso_abs))
            if intervalo_sec >= limiar_buraco:
                cd_key = ("buraco", servico, stop_id)
                if (t_passagem - self.cooldown_eventos.get(cd_key, 0)) > cooldown_b:
                    conf = self.conf_engine.confianca_buraco(
                        intervalo_sec, h_med, h_plan, num_pings=4, has_valid_shape=True, clock_diff=clock_diff
                    )
                    desc = (f"Intervalo de {intervalo_sec/60:.1f} min no ponto {stop_name}, sentido {destino or 'operação'}. "
                            f"A mediana observada é {h_med/60:.1f} min.")
                    evid = (f"gps.jsonl: passagens de {vid_ant} às {iso(t_anterior)} e de {vid} às {iso(t_passagem)} "
                            f"neste ponto | medido={intervalo_sec/60:.1f}min; limiar_buraco={limiar_buraco/60:.1f}min "
                            f"(fator_mediana={fator_med}x, h_mediana={h_med/60:.1f}min, h_planejado={h_plan/60:.0f}min)")
                    self.eventos.append({
                        "id_evento": self._proximo_id(),
                        "detectado_em": iso(t_passagem),
                        "tipo": "buraco",
                        "servico": servico,
                        "id_veiculo": vid,
                        "stop_id": stop_id,
                        "descricao": desc,
                        "evidencia": evid,
                        "confianca": conf,
                        "modelo_detector": self.modelo_detector
                    })
                    self.cooldown_eventos[cd_key] = t_passagem

        historico.append((t_passagem, vid, clock_diff))

    def _avaliar_desvio(self, vid, servico, shape_id, ping, st, m_ts):
        """Avalia afastamento lateral do traçado (Mudança de Itinerário) via parâmetros explícitos."""
        cfg_d = self.config["desvio"]
        min_off = cfg_d.get("min_afastamento_m", 100.0)
        min_vel = cfg_d.get("min_velocidade_kmh", 5.0)
        min_pings = cfg_d.get("min_pings_consecutivos", 3)
        min_dur = cfg_d.get("min_duracao_sec", 120)
        cooldown_d = cfg_d.get("cooldown_sec", 600)
        buf_tol = cfg_d.get("buffer_tolerancia_m", 60.0)

        off = ping["off"]
        vel = ping["vel"]

        if off > min_off and vel > min_vel:
            st["desvio_buffer"].append(ping)
            duracao = st["desvio_buffer"][-1]["t"] - st["desvio_buffer"][0]["t"]
            n_pings = len(st["desvio_buffer"])

            if n_pings >= min_pings and duracao >= min_dur:
                cd_key = ("desvio", vid)
                ultimo_envio = st["ultimo_evento_desvio_ts"]
                if (ping["t"] - ultimo_envio) > cooldown_d:
                    max_off = max(p["off"] for p in st["desvio_buffer"])
                    conf = self.conf_engine.confianca_desvio(
                        max_off, n_pings, duracao, has_valid_shape=True, clock_diff=ping["clock_diff"]
                    )
                    desc = (f"Veículo a mais de {int(min(p['off'] for p in st['desvio_buffer']))} m do traçado {shape_id} "
                            f"por {int(duracao/60)} minutos seguidos.")
                    evid = (f"gps.jsonl: {n_pings} registros de {vid} entre {iso(st['desvio_buffer'][0]['t'])} e {iso(ping['t'])} "
                            f"em [{ping['lat']:.4f}, {ping['lon']:.4f}] | afastamento_max={int(max_off)}m; "
                            f"limiar_desvio={min_off}m; duracao={int(duracao)}s (min={min_dur}s)")
                    self.eventos.append({
                        "id_evento": self._proximo_id(),
                        "detectado_em": iso(ping["t"]),
                        "tipo": "desvio",
                        "servico": servico,
                        "id_veiculo": vid,
                        "stop_id": "",
                        "descricao": desc,
                        "evidencia": evid,
                        "confianca": conf,
                        "modelo_detector": self.modelo_detector
                    })
                    st["ultimo_evento_desvio_ts"] = ping["t"]
        else:
            if off <= buf_tol and st["desvio_buffer"]:
                st["desvio_buffer"] = []

    def _avaliar_atraso(self, vid, servico, shape_id, destino, ping, st, m_ts):
        """Avalia atraso severo por retenção no trajeto via parâmetros explícitos."""
        cfg_a = self.config["atraso"]
        vel_max = cfg_a.get("vel_max_retencao_kmh", 3.0)
        tempo_min = cfg_a.get("tempo_min_retencao_sec", 420)
        cooldown_a = cfg_a.get("cooldown_sec", 900)
        buf_tol = self.config["desvio"].get("buffer_tolerancia_m", 60.0)

        off = ping["off"]
        vel = ping["vel"]

        if off <= buf_tol and vel < vel_max:
            if st["retencao_inicio"] is None:
                st["retencao_inicio"] = ping["t"]
            else:
                duracao_retencao = ping["t"] - st["retencao_inicio"]
                if duracao_retencao >= tempo_min:
                    cd_key = ("atraso", vid)
                    if (ping["t"] - st["ultimo_evento_atraso_ts"]) > cooldown_a:
                        conf = self.conf_engine.confianca_atraso(
                            duracao_retencao, nominal_sec=300, duracao_retencao_sec=duracao_retencao,
                            num_pings=len(st["last_pings"]), has_valid_shape=True, clock_diff=ping["clock_diff"]
                        )
                        desc = f"Veículo retido no traçado {shape_id} por {duracao_retencao/60:.1f} min na altura do km {ping['dist']/1000:.1f}."
                        evid = (f"gps.jsonl: {vid} parado/congestionado há {int(duracao_retencao/60)} min em "
                                f"[{ping['lat']:.5f}, {ping['lon']:.5f}] | vel={vel:.1f}km/h (limiar<{vel_max}km/h); "
                                f"duracao_retencao={int(duracao_retencao)}s (limiar>={tempo_min}s)")
                        self.eventos.append({
                            "id_evento": self._proximo_id(),
                            "detectado_em": iso(ping["t"]),
                            "tipo": "atraso",
                            "servico": servico,
                            "id_veiculo": vid,
                            "stop_id": "",
                            "descricao": desc,
                            "evidencia": evid,
                            "confianca": conf,
                            "modelo_detector": self.modelo_detector
                        })
                        st["ultimo_evento_atraso_ts"] = ping["t"]
        else:
            st["retencao_inicio"] = None

    def _avaliar_terminal_veiculo(self, vid, servico, shape_id, ping, st, m_ts):
        """Detecta veículo retido excessivamente no ponto de partida via parâmetros explícitos."""
        cfg_v = self.config["viagem_nao_saiu"]
        raio_term = cfg_v.get("raio_terminal_m", 250.0)
        fator_ret = cfg_v.get("fator_retencao_terminal", 2.5)
        piso_gap = cfg_v.get("min_gap_absoluto_sec", 1200)
        cooldown_v = cfg_v.get("cooldown_sec", 900)

        if shape_id not in self.gtfs.terminals:
            return
        term_id, term_nome, term_lat, term_lon = self.gtfs.terminals[shape_id]
        term_x, term_y = xy(term_lat, term_lon)
        px, py = xy(ping["lat"], ping["lon"])
        dist_term = np.hypot(px - term_x, py - term_y)

        if dist_term <= raio_term:
            if st["terminal_ts_entrada"] is None:
                st["terminal_ts_entrada"] = ping["t"]
            else:
                tempo_no_terminal = ping["t"] - st["terminal_ts_entrada"]
                h_plan = self.gtfs.get_planned_headway(shape_id, ping["t"], default_sec=600)
                limiar_ret = max(fator_ret * h_plan, float(piso_gap))

                if tempo_no_terminal >= limiar_ret:
                    cd_key = ("veiculo_retido_terminal", vid)
                    if (ping["t"] - self.cooldown_eventos.get(cd_key, 0)) > cooldown_v:
                        conf = self.conf_engine.confianca_viagem_nao_saiu(
                            gap_partida_sec=tempo_no_terminal, planejado_sec=h_plan,
                            retencao_veiculo_sec=tempo_no_terminal, num_pings=len(st["last_pings"])
                        )
                        desc = (f"Veículo alocado no terminal {term_nome} retido por {tempo_no_terminal/60:.0f} min "
                                f"sem iniciar viagem programada.")
                        evid = (f"gps.jsonl: {vid} estacionado a {int(dist_term)} m do terminal {term_id} desde {iso(st['terminal_ts_entrada'])} "
                                f"| retencao_medida={int(tempo_no_terminal/60)}min; limiar_retencao={limiar_ret/60:.0f}min "
                                f"({fator_ret}x h_plan={h_plan/60:.0f}min)")
                        self.eventos.append({
                            "id_evento": self._proximo_id(),
                            "detectado_em": iso(ping["t"]),
                            "tipo": "viagem_nao_saiu",
                            "servico": servico,
                            "id_veiculo": vid,
                            "stop_id": term_id,
                            "descricao": desc,
                            "evidencia": evid,
                            "confianca": conf,
                            "modelo_detector": self.modelo_detector
                        })
                        self.cooldown_eventos[cd_key] = ping["t"]
        else:
            if st["terminal_ts_entrada"] is not None:
                if ping["vel"] > 10.0 and ping["dist"] > 400:
                    self.partidas_terminal[shape_id].append((ping["t"], vid))
                    st["terminal_ts_entrada"] = None

    def _avaliar_buracos_de_despacho(self, m_ts):
        """Avalia se há intervalo excessivo sem nenhuma partida no terminal regulador."""
        cfg_v = self.config["viagem_nao_saiu"]
        fator_gap = cfg_v.get("fator_gap_terminal", 2.0)
        piso_gap = cfg_v.get("min_gap_absoluto_sec", 1200)
        cooldown_v = cfg_v.get("cooldown_sec", 900)

        for shape_id, term_info in self.gtfs.terminals.items():
            h_plan = self.gtfs.get_planned_headway(shape_id, m_ts, default_sec=600)
            partidas = self.partidas_terminal[shape_id]
            if not partidas:
                continue

            ultima_partida_ts, ultimo_vid = partidas[-1]
            gap_despacho = m_ts - ultima_partida_ts
            limiar_gap = max(fator_gap * h_plan, float(piso_gap))

            if gap_despacho >= limiar_gap:
                cd_key = ("gap_despacho", shape_id)
                if (m_ts - self.cooldown_eventos.get(cd_key, 0)) > cooldown_v:
                    term_id, term_nome, _, _ = term_info
                    servico = self.gtfs.info_shape.get(shape_id, ("desconhecido",))[0]
                    conf = self.conf_engine.confianca_viagem_nao_saiu(gap_despacho, h_plan)
                    desc = (f"Intervalo de {gap_despacho/60:.1f} min sem partidas no terminal regulador {term_nome}. "
                            f"Programado GTFS: {h_plan/60:.0f} min.")
                    evid = (f"gps.jsonl: última partida registrada às {iso(ultima_partida_ts)} ({ultimo_vid}) | "
                            f"gap_sem_partidas={int(gap_despacho/60)}min; limiar_despacho={limiar_gap/60:.0f}min "
                            f"({fator_gap}x h_plan={h_plan/60:.0f}min)")
                    self.eventos.append({
                        "id_evento": self._proximo_id(),
                        "detectado_em": iso(m_ts),
                        "tipo": "viagem_nao_saiu",
                        "servico": servico,
                        "id_veiculo": "",
                        "stop_id": term_id,
                        "descricao": desc,
                        "evidencia": evid,
                        "confianca": conf,
                        "modelo_detector": self.modelo_detector
                    })
                    self.cooldown_eventos[cd_key] = m_ts
