"""Testes unitários do Incremento 05: DetectorContinuo (GPS ao vivo/replay) e atraso dinâmico no meio do caminho."""
import os
import tempfile
import unittest
import numpy as np

from agente.vigilia import GuardiaoJornada, MotorVigilia
from eventos.detector_continuo import DetectorContinuo
from eventos.triagem import ServicoTriagem
from previsao.gtfs import xy


class _MockRede:
    def __init__(self):
        # Traçado reto simples em Copacabana no formato (x, y, d) de previsao.gtfs
        p0 = xy(-22.9700, -43.1860)
        p1 = xy(-22.9600, -43.1860)
        dist = float(np.hypot(p1[0] - p0[0], p1[1] - p0[1]))
        self.shapes = {"SH-557": (np.array([p0[0], p1[0]], dtype=float), np.array([p0[1], p1[1]], dtype=float), np.array([0.0, dist], dtype=float))}
        self.pontos = {"SH-557": [(0.0, "ST-1", "Posto 4"), (500.0, "ST-2", "Posto 3")]}
        self.stops = {"ST-1": ("Posto 4", -22.9700, -43.1860), "ST-2": ("Posto 3", -22.9650, -43.1860)}


class _MockExtras:
    linha = {"SH-557": ("557", "Rio das Pedras - Copacabana", "Copacabana")}


class _MockFonte:
    def __init__(self, T, regs):
        self._T = T
        self._regs = regs

    def agora(self):
        return self._T

    def instantaneo(self):
        return self._regs


class _MockPlanejadorVivo:
    def __init__(self, T, fatores, est, regs, eta_min=5.0):
        self.rede = _MockRede()
        self.ex = _MockExtras()
        self.fonte = _MockFonte(T, regs)
        self._T = T
        self._fatores = fatores
        self._est = est
        self.eta_min = eta_min

    def estado(self):
        por_shape = {"SH-557": ["V1", "V2"]}
        return self._T, self._est, por_shape, self._fatores

    def planeja(self, *args, **kwargs):
        return {
            "instante": self._T,
            "opcoes": [
                {
                    "duracao_min": 25.0,
                    "chegada_destino": self._T + 1500,
                    "baldeacoes": 0,
                    "caminhada_final_min": 3.0,
                    "precisao": "normal",
                    "pernas": [
                        {
                            "linha": "557",
                            "embarque_ponto": "Posto 4",
                            "proximos_onibus": [{"veiculo": "V1", "chegada": self._T + self.eta_min * 60, "em_min": self.eta_min}],
                        }
                    ],
                }
            ],
        }


class TestDetectorContinuo(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.csv_path = os.path.join(self.tmpdir.name, "decisoes.csv")
        self.triagem = ServicoTriagem(eventos_brutos=[], arq_decisoes=self.csv_path, incluir_exemplos_5_tipos=False)

    def tearDown(self):
        self.tmpdir.cleanup()

    def test_detecta_atraso_corredor_e_desvio_ao_vivo_com_cooldown(self):
        T = 1763730000.0
        # 3 pings deslocando-se ~400m a leste do shape SH-557 (afastamento > 100m, duracao = 150s)
        regs = {
            "V-DESV": [
                (T - 150, -22.9680, -43.1820, "SH-557", T - 150, "557"),
                (T - 75, -22.9670, -43.1820, "SH-557", T - 75, "557"),
                (T, -22.9660, -43.1820, "SH-557", T, "557"),
            ]
        }
        plan = _MockPlanejadorVivo(T=T, fatores={"SH-557": 1.65}, est={}, regs=regs)
        det = DetectorContinuo(plan, self.triagem)

        novos = det.executar_passo()
        tipos = {it["tipo"] for it in novos}
        self.assertIn("atraso", tipos)
        self.assertIn("desvio", tipos)
        self.assertTrue(all(it["origem_deteccao"] == "ao_vivo" for it in novos))

        # Segundo passo imediato deve respeitar cooldown (0 novos duplicados)
        novos_2 = det.executar_passo()
        self.assertEqual(len(novos_2), 0)

    def test_vigilia_alerta_piora_de_atraso_no_meio_do_caminho(self):
        T = 1763730000.0
        plan = _MockPlanejadorVivo(T=T, fatores={}, est={}, regs={}, eta_min=5.0)
        vigilia = MotorVigilia(planejador=plan, guardiao=GuardiaoJornada(cooldown_sec=60.0))
        vigilia.criar_vigilia(
            "u-mid",
            origem={"nome": "Posto 4", "lat": -22.97, "lon": -43.186},
            destino={"nome": "Centro", "lat": -22.90, "lon": -43.17},
            linha="557",
        )
        # 1º aviso: chegada normal em 5 min
        vigilia.executar_ciclo("u-mid", forcar_agora=True)
        p1 = vigilia.consumir_notificacoes("u-mid")
        self.assertEqual(p1["notificacoes"][0]["tipo"], "previsao_chegada")

        # No meio do caminho o ônibus atrasa +7 min (sobe para 12 min)
        plan.eta_min = 12.0
        vigilia.executar_ciclo("u-mid", forcar_agora=True)
        p2 = vigilia.consumir_notificacoes("u-mid")
        self.assertEqual(len(p2["notificacoes"]), 1)
        self.assertEqual(p2["notificacoes"][0]["tipo"], "atualizacao_atraso")
        self.assertIn("+7 min", p2["notificacoes"][0]["texto"])


if __name__ == "__main__":
    unittest.main()
