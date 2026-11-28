#!/usr/bin/env python3
"""Módulo de cálculo analítico e auditável do grau de confiança dos eventos operacionais.
Todos os pesos, limiares de corte e penalidades são totalmente configuráveis e alteráveis.
"""
import numpy as np
from .config import carregar_parametros

class ConfidenceEngine:
    """Motor configurável de cálculo de confiança para eventos operacionais."""

    def __init__(self, config=None):
        self.config = config or carregar_parametros()
        self.p = self.config.get("qualidade_sinal_e_penalidades", {})

    def atualizar_config(self, nova_config):
        """Permite alterar qualquer parâmetro de confiança em tempo de execução."""
        self.config.update(nova_config)
        self.p = self.config.get("qualidade_sinal_e_penalidades", {})

    def phi_amostral(self, n_pings):
        """Fator de persistência amostral: reduz ruído de leituras únicas."""
        if n_pings <= 0:
            return 0.30
        k = self.p.get("taxa_persistencia_k", 0.6)
        return min(1.0, 1.0 - np.exp(-k * n_pings))

    def penalidades(self, has_valid_shape=True, clock_diff=0, latency_sec=0):
        """Calcula penalidades multiplicativas com base na qualidade do sinal e GTFS."""
        fator = 1.0
        if not has_valid_shape:
            fator *= (1.0 - self.p.get("penalidade_sem_shape_gtfs", 0.20))
        if clock_diff > 120:
            fator *= (1.0 - self.p.get("penalidade_relogio_descalibrado", 0.30))
        tol_lat = self.p.get("latencia_tolerancia_sec", 180)
        if latency_sec > tol_lat:
            minutos_atraso = (latency_sec - tol_lat) / 60.0
            taxa = self.p.get("penalidade_latencia_por_minuto", 0.08)
            fator *= max(0.5, 1.0 - taxa * minutos_atraso)
        return fator

    def confianca_comboio(self, delta_segundos, num_pings=3, has_valid_shape=True, clock_diff=0, latency_sec=0):
        """Calcula grau de confiança para evento de Comboio."""
        cfg_c = self.config.get("comboio", {}).get("confianca", {})
        base = cfg_c.get("base", 0.85)
        f_amostra = self.phi_amostral(num_pings)

        if delta_segundos < 40:
            psi = cfg_c.get("psi_muito_proximo_40s", 1.00)
        elif delta_segundos < 80:
            psi = cfg_c.get("psi_medio_80s", 0.90)
        else:
            psi = cfg_c.get("psi_limite_120s", 0.78)

        penal = self.penalidades(has_valid_shape, clock_diff, latency_sec)
        conf = base * f_amostra * psi * penal

        low = cfg_c.get("limite_inferior", self.p.get("limite_inferior_geral", 0.40))
        high = cfg_c.get("limite_superior", self.p.get("limite_superior_geral", 0.98))
        return round(float(np.clip(conf, low, high)), 2)

    def confianca_buraco(self, intervalo_sec, mediana_sec, planejado_sec, num_pings=3, has_valid_shape=True, clock_diff=0, latency_sec=0):
        """Calcula grau de confiança para evento de Buraco de Intervalo."""
        cfg_b = self.config.get("buraco", {}).get("confianca", {})
        base = cfg_b.get("base", 0.82)
        ref = max(mediana_sec, planejado_sec, 300)
        razao = intervalo_sec / ref

        if razao >= 3.0:
            psi = cfg_b.get("psi_severo_3x", 1.00)
        elif razao >= 2.5:
            psi = cfg_b.get("psi_alto_2_5x", 0.90)
        elif razao >= 2.0:
            psi = cfg_b.get("psi_medio_2x", 0.80)
        else:
            psi = cfg_b.get("psi_moderado", 0.65)

        f_amostra = self.phi_amostral(num_pings)
        penal = self.penalidades(has_valid_shape, clock_diff, latency_sec)
        conf = base * f_amostra * psi * penal

        low = cfg_b.get("limite_inferior", 0.45)
        high = cfg_b.get("limite_superior", self.p.get("limite_superior_geral", 0.98))
        return round(float(np.clip(conf, low, high)), 2)

    def confianca_desvio(self, max_offset, num_pings, duracao_sec, has_valid_shape=True, clock_diff=0, latency_sec=0):
        """Calcula grau de confiança para Mudança de Itinerário (Desvio)."""
        cfg_d = self.config.get("desvio", {}).get("confianca", {})
        base = cfg_d.get("base", 0.80)

        if max_offset >= 500:
            psi = cfg_d.get("psi_severo_500m", 1.00)
        elif max_offset >= 250:
            psi = cfg_d.get("psi_alto_250m", 0.90)
        elif max_offset >= 120:
            psi = cfg_d.get("psi_medio_120m", 0.75)
        else:
            psi = cfg_d.get("psi_baixo", 0.60)

        f_amostra = self.phi_amostral(num_pings)
        penal = self.penalidades(has_valid_shape, clock_diff, latency_sec)
        conf = base * f_amostra * psi * penal

        low = cfg_d.get("limite_inferior", 0.45)
        high = cfg_d.get("limite_superior", self.p.get("limite_superior_geral", 0.98))
        return round(float(np.clip(conf, low, high)), 2)

    def confianca_atraso(self, atraso_sec, nominal_sec, duracao_retencao_sec=0, num_pings=5, has_valid_shape=True, clock_diff=0):
        """Calcula grau de confiança para Atraso significativo de viagem / retenção."""
        cfg_a = self.config.get("atraso", {}).get("confianca", {})
        base = cfg_a.get("base", 0.78)
        atraso_min = atraso_sec / 60.0

        if atraso_min >= 20.0:
            psi = cfg_a.get("psi_severo_20min", 1.00)
        elif atraso_min >= 15.0:
            psi = cfg_a.get("psi_alto_15min", 0.90)
        elif atraso_min >= 10.0:
            psi = cfg_a.get("psi_medio_10min", 0.80)
        else:
            psi = cfg_a.get("psi_moderado", 0.65)

        f_amostra = self.phi_amostral(num_pings)
        penal = self.penalidades(has_valid_shape, clock_diff, 0)
        conf = base * f_amostra * psi * penal

        low = cfg_a.get("limite_inferior", 0.40)
        high = cfg_a.get("limite_superior", 0.95)
        return round(float(np.clip(conf, low, high)), 2)

    def confianca_viagem_nao_saiu(self, gap_partida_sec, planejado_sec, retencao_veiculo_sec=0, num_pings=5, has_valid_shape=True):
        """Calcula grau de confiança para Viagem que não saiu (falha de partida no terminal)."""
        cfg_v = self.config.get("viagem_nao_saiu", {}).get("confianca", {})
        base = cfg_v.get("base", 0.82)
        razao = gap_partida_sec / max(planejado_sec, 300)

        if razao >= 2.5 or retencao_veiculo_sec >= 2.5 * planejado_sec:
            psi = cfg_v.get("psi_severo_2_5x", 1.00)
        elif razao >= 2.0 or retencao_veiculo_sec >= 2.0 * planejado_sec:
            psi = cfg_v.get("psi_alto_2x", 0.90)
        else:
            psi = cfg_v.get("psi_medio", 0.80)

        f_amostra = self.phi_amostral(num_pings)
        penal = self.penalidades(has_valid_shape, 0, 0)
        conf = base * f_amostra * psi * penal

        low = cfg_v.get("limite_inferior", 0.45)
        high = cfg_v.get("limite_superior", 0.96)
        return round(float(np.clip(conf, low, high)), 2)

# Instância padrão global para chamadas funcionais diretas
_engine_padrao = ConfidenceEngine()

def confianca_comboio(*args, **kwargs):
    return _engine_padrao.confianca_comboio(*args, **kwargs)

def confianca_buraco(*args, **kwargs):
    return _engine_padrao.confianca_buraco(*args, **kwargs)

def confianca_desvio(*args, **kwargs):
    return _engine_padrao.confianca_desvio(*args, **kwargs)

def confianca_atraso(*args, **kwargs):
    return _engine_padrao.confianca_atraso(*args, **kwargs)

def confianca_viagem_nao_saiu(*args, **kwargs):
    return _engine_padrao.confianca_viagem_nao_saiu(*args, **kwargs)
