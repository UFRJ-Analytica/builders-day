"""Testes unitários do Incremento 01: ServicoTriagem (Nível 3 + Verificador Humano + decisoes.csv)."""
import csv
import os
import tempfile
import unittest

from eventos.triagem import COLUNAS_DECISOES, ServicoTriagem


class _FakeLLM:
    modelo = "deepseek/deepseek-v4.1-flash-1017"

    class _Resp:
        def __init__(self, texto):
            self.texto = texto

    def chat(self, mensagens, temperatura=None, max_tokens=None):
        return self._Resp(
            '{"recomendacao": "avisar", "confianca_triagem": 0.88, '
            '"texto_sugerido": "Linha 557 com desvio em Copacabana. Considere alternativa.", '
            '"justificativa": "Desvio persistente de 223 m confirmado por 6 registros consecutivos."}'
        )


class TestServicoTriagem(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.csv_path = os.path.join(self.tmpdir.name, "decisoes.csv")
        self.eventos_mock = [
            {
                "tipo": "buraco",
                "servico": "557",
                "destino": "Copacabana",
                "ponto": "P1",
                "ponto_nome": "Ponto Albano",
                "lon": -43.18,
                "lat": -22.97,
                "t": 600,
                "intervalo_min": 28.0,
                "mediana_min": 10.0,
            },
            {
                "tipo": "comboio",
                "servico": "483",
                "destino": "Penha",
                "ponto": "P2",
                "ponto_nome": "Av. Brasil",
                "lon": -43.25,
                "lat": -22.85,
                "t": 900,
                "intervalo_min": 0.5,
                "mediana_min": 8.0,
            },
        ]
        self.svc = ServicoTriagem(eventos_brutos=self.eventos_mock, arq_decisoes=self.csv_path)

    def tearDown(self):
        self.tmpdir.cleanup()

    def test_carrega_5_tipos_de_eventos(self):
        itens = self.svc.listar()
        tipos = {it["tipo"] for it in itens}
        self.assertEqual(tipos, {"comboio", "buraco", "desvio", "atraso", "viagem_nao_saiu"})

    def test_decisao_humana_persiste_csv_e_calcula_concordancia(self):
        itens = self.svc.listar()
        ev_desvio = next(it for it in itens if it["tipo"] == "desvio")
        ev_comboio = next(it for it in itens if it["tipo"] == "comboio")
        ev_buraco = next(it for it in itens if it["tipo"] == "buraco")

        # 1. Aceita desvio (avisar -> homologado)
        it1, m1 = self.svc.decidir(ev_desvio["id_evento"], "aceitou", "Ana (CCO)")
        self.assertTrue(it1["homologado_para_aviso"])
        self.assertEqual(m1["taxa_concordancia_pct"], 100.0)

        # 2. Aceita comboio (nao_avisar -> não homologado para público)
        it2, _ = self.svc.decidir(ev_comboio["id_evento"], "aceitou", "Ana (CCO)")
        self.assertFalse(it2["homologado_para_aviso"])

        # 3. Ajusta texto do buraco (homologado com texto customizado)
        it3, m3 = self.svc.decidir(ev_buraco["id_evento"], "ajustou", "Ana (CCO)", "Linha 557 com atraso no Albano.")
        self.assertTrue(it3["homologado_para_aviso"])
        self.assertEqual(it3["texto_final"], "Linha 557 com atraso no Albano.")
        # 2 aceitos de 3 decididos = 66.7%
        self.assertEqual(m3["decididos"], 3)
        self.assertEqual(m3["aceitos"], 2)
        self.assertEqual(m3["ajustados"], 1)
        self.assertEqual(m3["taxa_concordancia_pct"], 66.7)

        # Verifica schema exato do CSV (11 colunas de modelo-decisoes.csv)
        with open(self.csv_path, encoding="utf-8", newline="") as f:
            reader = csv.DictReader(f)
            self.assertEqual(reader.fieldnames, COLUNAS_DECISOES)
            rows = list(reader)
            self.assertEqual(len(rows), 3)
            by_id = {r["id_evento"]: r for r in rows}
            self.assertEqual(by_id[ev_buraco["id_evento"]]["texto_final"], "Linha 557 com atraso no Albano.")
            self.assertEqual(by_id[ev_comboio["id_evento"]]["texto_final"], "")

        # Verifica filtro de eventos homologados
        homologados = self.svc.eventos_homologados(["557"])
        self.assertEqual(len(homologados), 2)

    def test_avaliar_com_llm_atualiza_modelo_e_texto(self):
        atualizado = self.svc.avaliar_com_llm("ev-desvio-557", llm=_FakeLLM())
        self.assertEqual(atualizado["modelo_triagem"], "deepseek/deepseek-v4.1-flash-1017")
        self.assertEqual(atualizado["confianca_triagem"], 0.88)
        self.assertEqual(atualizado["recomendacao"], "avisar")
        self.assertIn("Copacabana", atualizado["texto_sugerido"])

    def test_simular_evento_aparece_no_topo(self):
        novo = self.svc.simular_evento(tipo="desvio", servico="371", ponto_nome="Praça Seca")
        lista = self.svc.listar()
        self.assertEqual(lista[0]["id_evento"], novo["id_evento"])
        self.assertEqual(novo["servico"], "371")


if __name__ == "__main__":
    unittest.main()
