"""Testes unitários dos Incrementos 02 e 03: Guardião Determinístico, MotorVigilia e Rota Alternativa."""
import os
import tempfile
import unittest

from agente.agente import Agente
from agente.vigilia import GuardiaoJornada, MotorVigilia
from eventos.triagem import ServicoTriagem


class _FakePlanejador:
    class _Fonte:
        def agora(self):
            return 1763730000.0

    fonte = _Fonte()

    def planeja(self, lat_a, lon_a, lat_b, lon_b, raio_m=3000, max_opcoes=5, linhas_preferidas=None, instante=None, linhas_evitadas=None):
        evitar = set(map(str, linhas_evitadas or []))
        opcoes = []
        if "557" not in evitar:
            opcoes.append(
                {
                    "duracao_min": 25.0,
                    "chegada_destino": 1763731500.0,
                    "baldeacoes": 0,
                    "caminhada_final_min": 3.0,
                    "precisao": "normal",
                    "pernas": [
                        {
                            "linha": "557",
                            "nome": "Rio das Pedras - Copacabana",
                            "sentido": "Copacabana",
                            "embarque_ponto": "Posto 4",
                            "desembarque_ponto": "Terminal",
                            "paradas": 12,
                            "caminhada_ate_ponto_min": 2.0,
                            "proximos_onibus": [{"veiculo": "C30075", "chegada": 1763730300.0, "em_min": 5.0}],
                            "origem_da_espera": "ao_vivo",
                            "intervalo_programado_min": 10.0,
                            "embarque_previsto": 1763730300.0,
                            "chegada_prevista": 1763731320.0,
                        }
                    ],
                }
            )
        if "550" not in evitar:
            opcoes.append(
                {
                    "duracao_min": 29.0,
                    "chegada_destino": 1763731740.0,
                    "baldeacoes": 0,
                    "caminhada_final_min": 4.0,
                    "precisao": "normal",
                    "pernas": [
                        {
                            "linha": "550",
                            "nome": "Cidade de Deus - Gávea",
                            "sentido": "Copacabana",
                            "embarque_ponto": "Rua Santa Clara (200m)",
                            "desembarque_ponto": "Terminal",
                            "paradas": 14,
                            "caminhada_ate_ponto_min": 3.0,
                            "proximos_onibus": [{"veiculo": "C30999", "chegada": 1763730420.0, "em_min": 7.0}],
                            "origem_da_espera": "ao_vivo",
                            "intervalo_programado_min": 12.0,
                            "embarque_previsto": 1763730420.0,
                            "chegada_prevista": 1763731500.0,
                        }
                    ],
                }
            )
        return {"instante": 1763730000.0, "opcoes": opcoes[:max_opcoes]}


class TestVigiliaEGuardiao(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.csv_path = os.path.join(self.tmpdir.name, "decisoes.csv")
        self.vig_path = os.path.join(self.tmpdir.name, "vigilias.json")
        self.plan = _FakePlanejador()
        self.triagem = ServicoTriagem(eventos_brutos=[], arq_decisoes=self.csv_path)
        self.vigilia = MotorVigilia(planejador=self.plan, guardiao=GuardiaoJornada(cooldown_sec=60.0), arq_vigilias=self.vig_path)

    def tearDown(self):
        self.tmpdir.cleanup()

    def test_fluxo_completo_vigilia_evento_homologado_e_guardiao(self):
        uid = "passageiro-1"
        # Fluxo 1: cria vigília na linha 557
        vig = self.vigilia.criar_vigilia(
            uid,
            origem={"nome": "Copacabana", "lat": -22.97, "lon": -43.18},
            destino={"nome": "Centro", "lat": -22.90, "lon": -43.17},
            linha="557",
        )
        self.assertEqual(vig["estado"], "AGUARDANDO")

        # Fluxo 2: dispara ciclo proativo -> gera notificação de chegada com quicks
        env = self.vigilia.executar_ciclo(usuario_id=uid, forcar_agora=True)
        self.assertEqual(len(env), 1)
        dados = self.vigilia.consumir_notificacoes(uid)
        self.assertEqual(len(dados["notificacoes"]), 1)
        self.assertEqual(dados["notificacoes"][0]["tipo"], "previsao_chegada")
        self.assertTrue(any(q["tag"] == "vigilia:peguei" for q in dados["notificacoes"][0]["quicks"]))

        # Fluxo 3: Verificador Humano homologa desvio na 557 -> rota alternativa 550 é proposta
        item, _ = self.triagem.decidir("ev-desvio-557", "aceitou", "Ana (CCO)")
        disparadas = self.vigilia.processar_evento_homologado(item)
        self.assertEqual(len(disparadas), 1)
        dados_ev = self.vigilia.consumir_notificacoes(uid)
        self.assertEqual(dados_ev["notificacoes"][0]["rota_alternativa"]["linha"], "550")

        # Passageiro aceita mudar de rota para 550
        res_troca = self.vigilia.aplicar_acao_usuario(uid, "vigilia:mudar_rota")
        self.assertTrue(res_troca["ok"])
        self.assertEqual(res_troca["vigilia"]["linha"], "550")

        # Passageiro marca "Já peguei" -> estado EMBARCADO
        res_emb = self.vigilia.aplicar_acao_usuario(uid, "vigilia:peguei")
        self.assertEqual(res_emb["estado"], "EMBARCADO")

        # Guardião DEVE suprimir qualquer novo aviso após EMBARCADO
        env_pos = self.vigilia.executar_ciclo(usuario_id=uid, forcar_agora=True)
        self.assertEqual(len(env_pos), 0)
        dados_pos = self.vigilia.consumir_notificacoes(uid)
        self.assertEqual(len(dados_pos["notificacoes"]), 0)
        self.assertEqual(dados_pos["suprimidas_guardiao"][-1]["motivo_guardiao"], "STATUS_EMBARCADO")

    def test_agente_modo_mock_consulta_eventos_e_cria_vigilia(self):
        self.triagem.decidir("ev-desvio-557", "aceitou", "Ana (CCO)")
        ag = Agente(self.plan, triagem=self.triagem, vigilia=self.vigilia, modo_mock=True)
        resp = ag.responde("u-mock", "Quero pegar o 557 para Copacabana às 14h")
        self.assertIn("557", resp)
        self.assertIn("Alerta homologado pelo CCO", resp)
        self.assertIsNotNone(self.vigilia.obter_vigilia("u-mock"))

    def test_sincronizacao_perfil_web_no_agente(self):
        ag = Agente(self.plan, triagem=self.triagem, vigilia=self.vigilia, modo_mock=True)
        u = ag.usuario("u-sync-web")
        u["perfil"].update({
            "nome": "Maria", "bairro": "Copacabana", "logradouro": "Rua Siqueira Campos",
            "casa_lat": -22.9686, "casa_lon": -43.1861, "linhas_preferidas": ["557"],
            "receber_whatsapp": True, "acessibilidade": True,
        })
        # Sem horário: agente NÃO deve assumir — deve perguntar!
        resp_sem_hora = ag.responde("u-sync-web", "Quero ir para o Centro")
        self.assertIn("horário", resp_sem_hora.lower())
        self.assertIsNone(self.vigilia.obter_vigilia("u-sync-web"))

        # Com horário informado: cria vigília usando a casa cadastrada
        resp = ag.responde("u-sync-web", "Quero ir para o Centro às 14h")
        self.assertIn("557", resp)
        vig = self.vigilia.obter_vigilia("u-sync-web")
        self.assertIsNotNone(vig)
        self.assertAlmostEqual(vig["origem"]["lat"], -22.9686, places=4)

    def test_persistencia_vigilia_em_disco(self):
        self.vigilia.criar_vigilia(
            "u-persist",
            origem={"nome": "Casa", "lat": -22.95, "lon": -43.18},
            destino={"nome": "Centro", "lat": -22.90, "lon": -43.17},
            linha="483",
        )
        # Recarrega nova instância do mesmo arquivo JSON
        novo_motor = MotorVigilia(planejador=self.plan, arq_vigilias=self.vig_path)
        vig = novo_motor.obter_vigilia("u-persist")
        self.assertIsNotNone(vig)
        self.assertEqual(vig["linha"], "483")
        self.assertEqual(vig["estado"], "AGUARDANDO")


if __name__ == "__main__":
    unittest.main()
