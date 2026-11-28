#!/usr/bin/env python3
"""Testes automatizados para o Detector de Eventos, Triagem e Parametrização em builders-day."""
import unittest
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from src.gtfs_loader import GTFSLoader, ts, iso
from src.config import carregar_parametros, obter_config_padrao
from src.confidence import (
    ConfidenceEngine, confianca_comboio, confianca_buraco,
    confianca_desvio, confianca_atraso, confianca_viagem_nao_saiu
)
from src.triagem_agent import TriagemAgent
from src.event_detector import EventDetector

class TestConfig(unittest.TestCase):
    def test_load_default_config(self):
        cfg = carregar_parametros()
        self.assertIn("comboio", cfg)
        self.assertIn("buraco", cfg)
        self.assertIn("desvio", cfg)
        self.assertIn("atraso", cfg)
        self.assertIn("viagem_nao_saiu", cfg)
        self.assertIn("qualidade_sinal_e_penalidades", cfg)

        self.assertEqual(cfg["comboio"]["max_headway_sec"], 120)
        self.assertEqual(cfg["buraco"]["fator_mediana"], 2.0)
        self.assertEqual(cfg["desvio"]["min_afastamento_m"], 100.0)

    def test_override_confidence_values(self):
        custom_cfg = carregar_parametros()
        custom_cfg["comboio"]["confianca"]["base"] = 0.95
        engine = ConfidenceEngine(config=custom_cfg)
        conf = engine.confianca_comboio(30, num_pings=5)
        self.assertGreaterEqual(conf, 0.90)

class TestConfidenceScores(unittest.TestCase):
    def test_confidence_range(self):
        c1 = confianca_comboio(30, num_pings=5)
        self.assertTrue(0.40 <= c1 <= 1.00)

        c2 = confianca_buraco(1800, 300, 600, num_pings=4)
        self.assertTrue(0.45 <= c2 <= 1.00)

        c3 = confianca_desvio(400, num_pings=6, duracao_sec=300)
        self.assertTrue(0.45 <= c3 <= 1.00)

        c4 = confianca_atraso(1200, 400, duracao_retencao_sec=500)
        self.assertTrue(0.40 <= c4 <= 1.00)

        c5 = confianca_viagem_nao_saiu(1800, 600)
        self.assertTrue(0.45 <= c5 <= 1.00)

    def test_penalties(self):
        c_normal = confianca_comboio(40, num_pings=5, clock_diff=10)
        c_descalibrado = confianca_comboio(40, num_pings=5, clock_diff=300)
        self.assertLess(c_descalibrado, c_normal)

class TestTriagemAgent(unittest.TestCase):
    def setUp(self):
        self.cfg = carregar_parametros()
        self.triagem = TriagemAgent(config=self.cfg)

    def test_triage_buraco_avisar(self):
        ev = {
            "id_evento": "ev-test-1",
            "detectado_em": "2026-11-21T13:30:00Z",
            "tipo": "buraco",
            "servico": "557",
            "id_veiculo": "C30070",
            "stop_id": "6y3m",
            "descricao": "Buraco de intervalo de 20 min.",
            "confianca": 0.85
        }
        dec = self.triagem.avaliar_evento(ev)
        self.assertEqual(dec["recomendacao"], "avisar")
        self.assertIn("557", dec["texto_sugerido"])
        self.assertIn("Política", dec["justificativa"])

    def test_triage_comboio_nao_avisar(self):
        ev = {
            "id_evento": "ev-test-2",
            "detectado_em": "2026-11-21T13:35:00Z",
            "tipo": "comboio",
            "servico": "557",
            "id_veiculo": "C30049",
            "stop_id": "6y3m",
            "descricao": "Comboio com 40s de diferença.",
            "confianca": 0.88
        }
        dec = self.triagem.avaliar_evento(ev)
        self.assertEqual(dec["recomendacao"], "nao_avisar")
        self.assertIn("nao_avisar por padrão", dec["justificativa"])

if __name__ == "__main__":
    unittest.main()
