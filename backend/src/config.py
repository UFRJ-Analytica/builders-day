#!/usr/bin/env python3
"""Módulo de configuração dos parâmetros operacionais e valores de confiança alteráveis."""
import json
import os
from dataclasses import dataclass, field
from typing import Dict, Any

DEFAULT_CONFIG_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "config",
    "parametros_eventos.json"
)

def carregar_parametros(caminho=None) -> Dict[str, Any]:
    """Carrega parâmetros operacionais a partir de arquivo JSON, com fallback e suporte a override."""
    caminho = caminho or DEFAULT_CONFIG_PATH
    if os.path.isfile(caminho):
        try:
            with open(caminho, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            print(f"[AVISO] Falha ao ler {caminho}: {e}. Usando configuração padrão.")
    return obter_config_padrao()

def salvar_parametros(config: Dict[str, Any], caminho=None):
    """Persiste novos valores de parâmetros ou de confiança no arquivo JSON."""
    caminho = caminho or DEFAULT_CONFIG_PATH
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    with open(caminho, "w", encoding="utf-8") as f:
        json.dump(config, f, indent=2, ensure_ascii=False)

def obter_config_padrao() -> Dict[str, Any]:
    """Retorna dicionário completo com todos os parâmetros e valores de confiança padrão."""
    return {
        "comboio": {
            "max_headway_sec": 120,
            "max_distancia_shape_m": 300.0,
            "min_velocidade_kmh": 5.0,
            "cooldown_sec": 300,
            "politica_envio_publico": "nao_avisar",
            "min_confianca_avisar": 0.90,
            "confianca": {
                "base": 0.85,
                "psi_muito_proximo_40s": 1.00,
                "psi_medio_80s": 0.90,
                "psi_limite_120s": 0.78,
                "limite_inferior": 0.40,
                "limite_superior": 0.98
            }
        },
        "buraco": {
            "fator_mediana": 2.0,
            "fator_planejado": 1.8,
            "min_intervalo_absoluto_sec": 720,
            "tamanho_janela_passagens": 10,
            "cooldown_sec": 600,
            "politica_envio_publico": "avisar",
            "min_confianca_avisar": 0.65,
            "confianca": {
                "base": 0.82,
                "psi_severo_3x": 1.00,
                "psi_alto_2_5x": 0.90,
                "psi_medio_2x": 0.80,
                "psi_moderado": 0.65,
                "limite_inferior": 0.45,
                "limite_superior": 0.98
            }
        },
        "desvio": {
            "buffer_tolerancia_m": 60.0,
            "min_afastamento_m": 100.0,
            "afastamento_severo_m": 300.0,
            "min_pings_consecutivos": 3,
            "min_duracao_sec": 120,
            "min_velocidade_kmh": 5.0,
            "cooldown_sec": 600,
            "politica_envio_publico": "avisar",
            "min_confianca_avisar": 0.70,
            "confianca": {
                "base": 0.80,
                "psi_severo_500m": 1.00,
                "psi_alto_250m": 0.90,
                "psi_medio_120m": 0.75,
                "psi_baixo": 0.60,
                "limite_inferior": 0.45,
                "limite_superior": 0.98
            }
        },
        "atraso": {
            "vel_max_retencao_kmh": 3.0,
            "tempo_min_retencao_sec": 420,
            "fator_tempo_nominal": 1.5,
            "min_atraso_absoluto_sec": 600,
            "cooldown_sec": 900,
            "politica_envio_publico": "avisar",
            "min_confianca_avisar": 0.70,
            "confianca": {
                "base": 0.78,
                "psi_severo_20min": 1.00,
                "psi_alto_15min": 0.90,
                "psi_medio_10min": 0.80,
                "psi_moderado": 0.65,
                "limite_inferior": 0.40,
                "limite_superior": 0.95
            }
        },
        "viagem_nao_saiu": {
            "raio_terminal_m": 250.0,
            "fator_retencao_terminal": 2.5,
            "fator_gap_terminal": 2.0,
            "min_gap_absoluto_sec": 1200,
            "cooldown_sec": 900,
            "politica_envio_publico": "avisar",
            "min_confianca_avisar": 0.70,
            "confianca": {
                "base": 0.82,
                "psi_severo_2_5x": 1.00,
                "psi_alto_2x": 0.90,
                "psi_medio": 0.80,
                "limite_inferior": 0.45,
                "limite_superior": 0.96
            }
        },
        "qualidade_sinal_e_penalidades": {
            "taxa_persistencia_k": 0.6,
            "penalidade_relogio_descalibrado": 0.30,
            "penalidade_sem_shape_gtfs": 0.20,
            "latencia_tolerancia_sec": 180,
            "penalidade_latencia_por_minuto": 0.08,
            "limite_inferior_geral": 0.40,
            "limite_superior_geral": 0.98
        }
    }
