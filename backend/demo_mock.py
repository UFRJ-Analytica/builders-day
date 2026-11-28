#!/usr/bin/env python3
"""Demonstração e teste Mock ponta a ponta (sem necessidade de OPENROUTER_API_KEY).

Executa no terminal todos os 3 fluxos da especificação + Verificador Humano + Guardião:
  1. Fluxo 1: Passageiro conversa no WhatsApp (Modo Mock) e ativa vigília na Linha 557.
  2. Fluxo 2: Motor de Vigília dispara previsão proativa de chegada com quicks.
  3. Fluxo 3 (Nível 3 + Human-in-the-Loop): Verificador Humano (CCO) homologa desvio na 557
     -> grava entregas/decisoes.csv -> calcula rota alternativa (excluindo 557) e envia no WhatsApp.
  4. Passageiro aceita a rota alternativa e depois clica em "Já peguei" (EMBARCADO).
  5. Guardião Determinístico bloqueia novos alertas pós-embarque e registra o motivo auditável.

Uso:
    cd builders-day/backend
    py -3.11 demo_mock.py
"""
import os
import tempfile

from agente.agente import Agente
from agente.vigilia import GuardiaoJornada, MotorVigilia
from eventos.triagem import ServicoTriagem


class PlanejadorMock:
    """Mock leve do Planejador para rodar a demonstração em < 1 segundo sem carregar o GTFS completo."""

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
                    "duracao_min": 24.0,
                    "chegada_destino": 1763731440.0,
                    "baldeacoes": 0,
                    "caminhada_final_min": 3.0,
                    "precisao": "normal",
                    "pernas": [
                        {
                            "linha": "557",
                            "nome": "Rio das Pedras - Copacabana",
                            "sentido": "Copacabana",
                            "embarque_ponto": "Av. Nossa Sra. de Copacabana (Posto 4)",
                            "desembarque_ponto": "Terminal",
                            "paradas": 12,
                            "caminhada_ate_ponto_min": 2.0,
                            "proximos_onibus": [{"veiculo": "C30075", "chegada": 1763730300.0, "em_min": 5.0}],
                            "origem_da_espera": "ao_vivo",
                            "intervalo_programado_min": 10.0,
                            "embarque_previsto": 1763730300.0,
                            "chegada_prevista": 1763731260.0,
                        }
                    ],
                }
            )
        if "550" not in evitar:
            opcoes.append(
                {
                    "duracao_min": 28.0,
                    "chegada_destino": 1763731680.0,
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
                            "proximos_onibus": [{"veiculo": "C30999", "chegada": 1763730360.0, "em_min": 6.0}],
                            "origem_da_espera": "ao_vivo",
                            "intervalo_programado_min": 12.0,
                            "embarque_previsto": 1763730360.0,
                            "chegada_prevista": 1763731440.0,
                        }
                    ],
                }
            )
        return {"instante": 1763730000.0, "opcoes": opcoes[:max_opcoes]}


def main():
    print("=" * 72)
    print("DEMO MOCK E2E · MONITOR INTELIGENTE DA MOBILIDADE (SMTR RIO)")
    print("=" * 72)

    with tempfile.TemporaryDirectory() as tmp:
        csv_demo = os.path.join(tmp, "decisoes-demo.csv")
        plan = PlanejadorMock()
        triagem = ServicoTriagem(eventos_brutos=[], arq_decisoes=csv_demo)
        vigilia = MotorVigilia(planejador=plan, guardiao=GuardiaoJornada(cooldown_sec=30.0))
        ag = Agente(plan, triagem=triagem, vigilia=vigilia, modo_mock=True)

        uid = "passageiro-demo"

        print("\n[1] FLUXO 1 — Passageiro solicita viagem e preferência no WhatsApp")
        msg_user = "Quero ir de Copacabana para o Centro às 14h, prefiro a linha 557"
        print(f"  Passageiro: {msg_user}")
        resp = ag.responde(uid, msg_user)
        print(f"  Assistente: {resp}")

        print("\n[2] FLUXO 2 — Motor de Vigília dispara previsão proativa perto do horário")
        vigilia.executar_ciclo(usuario_id=uid, forcar_agora=True)
        pacote_2 = vigilia.consumir_notificacoes(uid)
        for n in pacote_2["notificacoes"]:
            print(f"  [PUSH WhatsApp] {n['texto']}")
            print(f"  [Botões rápidos] {[q['label'] for q in n['quicks']]}")

        print("\n[3] FLUXO 3 — Verificador Humano (CCO) homologa evento de DESVIO na Linha 557")
        item, metricas = triagem.decidir(
            "ev-desvio-557",
            decisao_humana="ajustou",
            operador="Giovanni (CCO)",
            texto_final="Linha 557 com desvio em Copacabana (Posto 4). Pontos do trecho temporariamente sem atendimento.",
        )
        print(f"  [CCO] Decisão registrada em CSV ({csv_demo}): {item['decisao_humana']} por {item['operador']}")
        print(f"  [CCO] Métricas: decididos={metricas['decididos']}, homologados={metricas['homologados_avisar']}")

        vigilia.processar_evento_homologado(item)
        pacote_3 = vigilia.consumir_notificacoes(uid)
        for n in pacote_3["notificacoes"]:
            print(f"  [PUSH WhatsApp] {n['texto']}")
            print(f"  [Botões rápidos] {[q['label'] for q in n['quicks']]}")

        print("\n[4] AÇÃO DO PASSAGEIRO — Clica em 'Mudar de rota' e depois 'Já peguei'")
        r_mudar = vigilia.aplicar_acao_usuario(uid, "vigilia:mudar_rota")
        print(f"  -> Clique [Mudar de rota]: {r_mudar['resposta']}")
        r_peguei = vigilia.aplicar_acao_usuario(uid, "vigilia:peguei")
        print(f"  -> Clique [Já peguei]:     {r_peguei['resposta']} (estado={r_peguei['estado']})")

        print("\n[5] GUARDIÃO DETERMINÍSTICO — Tentativa de novo aviso após EMBARCADO")
        tentativa = vigilia.executar_ciclo(usuario_id=uid, forcar_agora=True)
        pacote_5 = vigilia.consumir_notificacoes(uid)
        print(f"  Mensagens enviadas após embarque: {len(tentativa)} (esperado: 0)")
        print(f"  Log de supressão do Guardião:     {pacote_5['suprimidas_guardiao'][-1]}")
        print("\n" + "=" * 72)
        print("DEMO CONCLUÍDA COM SUCESSO!")
        print("=" * 72)


if __name__ == "__main__":
    main()
