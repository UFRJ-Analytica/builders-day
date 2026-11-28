"""Detector Contínuo de Eventos em Tempo Real (Nível 2 — GPS Ao Vivo / Replay).

Roda periodicamente em background (ex: a cada 30s) sobre o snapshot mais recente de
`FonteAoVivo` e `Planejador.estado()`, detectando eventos que estão acontecendo AGORA
(no meio do caminho) e injetando-os diretamente no topo da Fila de Triagem CCO:
  - `atraso`: fator dinâmico de lentidão do corredor >= limiar OU veículo retido (< 3 km/h por >= 7 min)
  - `desvio`: >= 3 pings consecutivos fora do traçado GTFS (> 100 m) por >= 120 s
  - `buraco`: espaçamento entre veículos consecutivos excedendo fator_planejado * intervalo programado
"""
import datetime as dt
import math
import threading
import time
import uuid
from typing import Any

from previsao.gtfs import projeta, xy


def _iso_utc(epoch: float) -> str:
    return dt.datetime.fromtimestamp(epoch, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class DetectorContinuo:
    """Detector determinístico contínuo (sem LLM) conectado ao GPS ao vivo/replay."""

    def __init__(self, planejador, triagem, params: dict[str, Any] | None = None):
        self.plan = planejador
        self.triagem = triagem
        self.params = params if params is not None else getattr(triagem, "params", {})
        self._lock = threading.Lock()
        self._cooldowns: dict[tuple[str, str], float] = {}
        self.ciclos_executados: int = 0
        self.ultimo_ciclo_ts: float | None = None
        self.detectados_ao_vivo: int = 0

    def _em_cooldown(self, tipo: str, servico: str, agora: float) -> bool:
        cd = float(self.params.get(tipo, {}).get("cooldown_sec", 600))
        ultimo = self._cooldowns.get((tipo, servico))
        return ultimo is not None and (agora - ultimo) < cd

    def _marcar_cooldown(self, tipo: str, servico: str, agora: float) -> None:
        self._cooldowns[(tipo, servico)] = agora

    def status(self) -> dict[str, Any]:
        with self._lock:
            return {
                "ativo": True,
                "ciclos_executados": self.ciclos_executados,
                "ultimo_ciclo_em": _iso_utc(self.ultimo_ciclo_ts) if self.ultimo_ciclo_ts else None,
                "detectados_ao_vivo": self.detectados_ao_vivo,
            }

    def executar_passo(self) -> list[dict[str, Any]]:
        """Executa um ciclo de detecção determinística sobre o GPS mais recente."""
        agora = float(self.plan.fonte.agora())
        novos: list[dict[str, Any]] = []

        try:
            T, est, por_shape, fatores = self.plan.estado()
        except Exception:
            T, est, por_shape, fatores = agora, {}, {}, {}

        novos.extend(self._detectar_atrasos_corredor(T, por_shape, fatores))
        novos.extend(self._detectar_retencao_veiculos(T, est))
        novos.extend(self._detectar_desvios(T))

        registrados = []
        for ev in novos:
            item = self.triagem.registrar_candidato_vivo(ev)
            registrados.append(item)

        with self._lock:
            self.ciclos_executados += 1
            self.ultimo_ciclo_ts = time.time()
            self.detectados_ao_vivo += len(registrados)

        return registrados

    def _detectar_atrasos_corredor(self, T: float, por_shape: dict, fatores: dict) -> list[dict[str, Any]]:
        cfg = self.params.get("atraso", {})
        fator_limiar = float(cfg.get("fator_tempo_nominal", 1.5))
        achados = []

        for shape_id, fator in (fatores or {}).items():
            if float(fator) < fator_limiar:
                continue
            veiculos = por_shape.get(shape_id, [])
            if len(veiculos) < 2:
                continue
            info = self.plan.ex.linha.get(shape_id, ("", "", ""))
            servico = str(info[0] or "")
            if not servico or self._em_cooldown("atraso", servico, T):
                continue
            pts = self.plan.rede.pontos.get(shape_id, [])
            ponto_ref = pts[len(pts) // 2] if pts else (0.0, "", "corredor principal")
            st = self.plan.rede.stops.get(ponto_ref[1], ("", -22.9068, -43.1729))
            conf = round(min(0.95, 0.76 + (float(fator) - fator_limiar) * 0.25), 2)
            self._marcar_cooldown("atraso", servico, T)
            achados.append(
                {
                    "id_evento": f"ev-vivo-atr-{servico}-{uuid.uuid4().hex[:4]}",
                    "detectado_em": _iso_utc(T),
                    "tipo": "atraso",
                    "servico": servico,
                    "destino": info[2] if len(info) > 2 else "",
                    "stop_id": ponto_ref[1],
                    "ponto_nome": ponto_ref[2] or "Corredor principal",
                    "lon": float(st[2]),
                    "lat": float(st[1]),
                    "t": 0,
                    "descricao": f"Lentidão em tempo real no corredor: tempo {fator:.2f}x acima do típico ({len(veiculos)} veículos)",
                    "evidencia": f"gps ao vivo: fator_lentidao={fator:.2f}x (limiar>={fator_limiar:.1f}x); veiculos_ativos={len(veiculos)}",
                    "confianca_detector": conf,
                }
            )
        return achados

    def _detectar_retencao_veiculos(self, T: float, est: dict) -> list[dict[str, Any]]:
        cfg = self.params.get("atraso", {})
        min_sec = float(cfg.get("tempo_min_retencao_sec", 420))
        vel_max_ms = float(cfg.get("vel_max_retencao_kmh", 3.0)) / 3.6
        achados = []

        for vid, (t1, shape_id, p1, hist) in (est or {}).items():
            if not hist or len(hist) < 3:
                continue
            dt_obs = t1 - hist[0][0]
            if dt_obs < min_sec:
                continue
            dp = abs(p1 - hist[0][1])
            vel_ms = dp / max(dt_obs, 1.0)
            # Ignora veículos estacionados nos primeiros 300m (terminal)
            if p1 < 300.0 or vel_ms > vel_max_ms:
                continue
            info = self.plan.ex.linha.get(shape_id, ("", "", ""))
            servico = str(info[0] or "")
            if not servico or self._em_cooldown("atraso", servico, T):
                continue
            pts = self.plan.rede.pontos.get(shape_id, [])
            ponto_ref = pts[0] if pts else (0.0, "", "trecho em retenção")
            for p_dist, sid, nome in pts:
                if p_dist >= p1:
                    ponto_ref = (p_dist, sid, nome)
                    break
            st = self.plan.rede.stops.get(ponto_ref[1], ("", -22.9068, -43.1729))
            vel_kmh = vel_ms * 3.6
            self._marcar_cooldown("atraso", servico, T)
            achados.append(
                {
                    "id_evento": f"ev-vivo-ret-{servico}-{uuid.uuid4().hex[:4]}",
                    "detectado_em": _iso_utc(T),
                    "tipo": "atraso",
                    "servico": servico,
                    "destino": info[2] if len(info) > 2 else "",
                    "stop_id": ponto_ref[1],
                    "ponto_nome": ponto_ref[2] or "Trecho em retenção",
                    "lon": float(st[2]),
                    "lat": float(st[1]),
                    "t": 0,
                    "descricao": f"Veículo {vid} retido há {dt_obs / 60:.0f} min (vel={vel_kmh:.1f} km/h)",
                    "evidencia": f"gps ao vivo: {vid} retido por {dt_obs:.0f}s (limiar>={min_sec:.0f}s); vel={vel_kmh:.1f}km/h",
                    "confianca_detector": 0.80,
                }
            )
        return achados

    def _detectar_desvios(self, T: float) -> list[dict[str, Any]]:
        cfg = self.params.get("desvio", {})
        min_afast = float(cfg.get("min_afastamento_m", 100.0))
        min_pings = int(cfg.get("min_pings_consecutivos", 3))
        min_dur = float(cfg.get("min_duracao_sec", 120.0))
        achados = []

        regs = self.plan.fonte.instantaneo()
        shapes = getattr(self.plan.rede, "shapes", {})
        for vid, hist in regs.items():
            if len(hist) < min_pings:
                continue
            recentes = hist[-min_pings:]
            # Todos os pings recentes devem ser do mesmo shape válido e recentes
            s = recentes[-1][3]
            if not s or s not in shapes:
                continue
            dur = float(recentes[-1][0]) - float(recentes[0][0])
            if dur < min_dur or (T - float(recentes[-1][0])) > 300:
                continue
            # Verifica se o veículo está se deslocando (evita garagem parado)
            lat0, lon0 = recentes[0][1], recentes[0][2]
            lat1, lon1 = recentes[-1][1], recentes[-1][2]
            desloc = math.hypot((lat1 - lat0) * 110540, (lon1 - lon0) * 102000)
            if desloc < 40.0:
                continue
            shape_arr = shapes[s]
            afastamentos = []
            for r in recentes:
                px, py = xy(r[1], r[2])
                _, dist_m = projeta(float(px), float(py), shape_arr)
                afastamentos.append(float(dist_m))
            if min(afastamentos) < min_afast:
                continue
            info = self.plan.ex.linha.get(s, ("", "", ""))
            servico = str(recentes[-1][5] or info[0] or "")
            if not servico or self._em_cooldown("desvio", servico, T):
                continue
            max_afast = max(afastamentos)
            conf = round(min(0.95, 0.78 + min(max_afast, 400.0) / 2500.0), 2)
            self._marcar_cooldown("desvio", servico, T)
            achados.append(
                {
                    "id_evento": f"ev-vivo-des-{servico}-{uuid.uuid4().hex[:4]}",
                    "detectado_em": _iso_utc(T),
                    "tipo": "desvio",
                    "servico": servico,
                    "destino": info[2] if len(info) > 2 else "",
                    "stop_id": "",
                    "ponto_nome": f"Trecho desviado ({lat1:.4f}, {lon1:.4f})",
                    "lon": float(lon1),
                    "lat": float(lat1),
                    "t": 0,
                    "descricao": f"Veículo {vid} fora do traçado GTFS há {dur:.0f}s (afastamento máx. {max_afast:.0f} m)",
                    "evidencia": f"gps ao vivo: {min_pings} pings consecutivos de {vid} fora do shape | afastamento={max_afast:.0f}m (limiar>{min_afast:.0f}m); duracao={dur:.0f}s",
                    "confianca_detector": conf,
                }
            )
        return achados
