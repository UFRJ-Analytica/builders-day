#!/usr/bin/env python3
"""Módulo do Agente de Triagem (Nível 3) da SMTR.
Avalia alertas do detector com base em políticas de envio e limiares de confiança configuráveis.
"""
import datetime as dt
from .gtfs_loader import ts, iso
from .config import carregar_parametros

class TriagemAgent:
    def __init__(self, config=None, modelo_triagem="gemini-2.5-flash"):
        self.config = config or carregar_parametros()
        self.modelo_triagem = modelo_triagem

    def avaliar_evento(self, evento, operador="Operador CCO (time)"):
        """Avalia um evento candidato gerado pelo detector e produz a decisão de triagem."""
        t_detect = ts(evento["detectado_em"])
        t_aval = t_detect + 15.0   # Avaliado 15 segundos após detecção
        t_decisao = t_aval + 35.0  # Decisão humana 35 segundos depois

        tipo = evento["tipo"]
        servico = evento["servico"]
        conf_det = float(evento["confianca"])
        desc = evento["descricao"]
        stop_id = evento.get("stop_id") or ""
        vid = evento.get("id_veiculo") or ""

        # Recupera parâmetros específicos do evento a partir do config
        cfg_tipo = self.config.get(tipo, {})
        politica_padrao = cfg_tipo.get("politica_envio_publico", "nao_avisar")
        min_conf_avisar = float(cfg_tipo.get("min_confianca_avisar", 0.70))

        # Calibra confiança da triagem com base no contexto operacional
        conf_triagem = round(min(0.98, max(0.40, conf_det * 0.96)), 2)

        recomendacao = "nao_avisar"
        texto_sugerido = ""
        justificativa = ""
        decisao_humana = "aceitou"
        texto_final = ""

        # Avaliação com base nos parâmetros configurados
        if politica_padrao == "avisar" and conf_triagem >= min_conf_avisar:
            recomendacao = "avisar"
            if tipo == "buraco":
                texto_sugerido = (f"Atenção: Linha {servico} operando com intervalo acima do normal. "
                                  f"Maior tempo de espera previsto.")
                justificativa = (f"[Política: avisar se conf >= {min_conf_avisar}; conf={conf_triagem}] "
                                 f"Intervalo observado supera o dobro da mediana da linha.")
            elif tipo == "desvio":
                texto_sugerido = f"Linha {servico} com desvio temporário de itinerário. Alguns pontos podem não ser atendidos."
                justificativa = (f"[Política: avisar se conf >= {min_conf_avisar}; conf={conf_triagem}] "
                                 f"Afastamento significativo e persistente do traçado oficial.")
            elif tipo == "viagem_nao_saiu":
                texto_sugerido = f"Linha {servico} com atraso nas partidas do ponto inicial. Regularização em andamento."
                justificativa = (f"[Política: avisar se conf >= {min_conf_avisar}; conf={conf_triagem}] "
                                 f"Falta de partidas no terminal excede o dobro do intervalo planejado.")
            elif tipo == "atraso":
                texto_sugerido = f"Linha {servico} enfrenta retenção no percurso. Viagens com tempo de viagem estendido."
                justificativa = (f"[Política: avisar se conf >= {min_conf_avisar}; conf={conf_triagem}] "
                                 f"Veículo retido no traçado principal por tempo excessivo.")
            else:
                texto_sugerido = f"Linha {servico} com alteração operacional detectada."
                justificativa = f"Evento do tipo {tipo} com confiança {conf_triagem} suficiente para aviso."

            texto_final = texto_sugerido
        else:
            recomendacao = "nao_avisar"
            if politica_padrao == "nao_avisar":
                justificativa = (f"[Política: nao_avisar por padrão para {tipo}] "
                                 f"Ocorrência de relevância estritamente operacional para supervisão do CCO.")
            else:
                justificativa = (f"[Política: nao_avisar pois conf={conf_triagem} < {min_conf_avisar}] "
                                 f"Grau de confiança abaixo do limiar mínimo de comunicação ao passageiro.")
            texto_final = ""

        return {
            "id_evento": evento["id_evento"],
            "avaliado_em": iso(t_aval),
            "modelo_triagem": self.modelo_triagem,
            "confianca_triagem": conf_triagem,
            "recomendacao": recomendacao,
            "texto_sugerido": texto_sugerido,
            "justificativa": justificativa,
            "decisao_humana": decisao_humana,
            "operador": operador,
            "decidido_em": iso(t_decisao),
            "texto_final": texto_final
        }

    def triar_eventos(self, eventos, operador="Operador CCO (time)"):
        """Processa em lote todos os eventos candidatos e retorna as decisões."""
        decisoes = []
        for ev in eventos:
            dec = self.avaliar_evento(ev, operador=operador)
            decisoes.append(dec)
        return decisoes
