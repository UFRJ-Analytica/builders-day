#!/usr/bin/env python3
"""Script CLI principal para execução do Detector de Eventos (Nível 2) e Triagem (Nível 3).

Exemplo de uso:
    python detectar_eventos.py --gps ../../builders-day-rio/mobilidade/exemplos/linha-557/gps.jsonl/gps.jsonl \
                               --gtfs ../../builders-day-rio/mobilidade/referencias/gtfs_schedule.zip \
                               --config config/parametros_eventos.json \
                               --saida-eventos eventos.csv \
                               --saida-decisoes decisoes.csv
"""
import argparse
import csv
import sys
import os
import collections

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from src.gtfs_loader import GTFSLoader
from src.gps_cleaner import iter_minutos_gps
from src.config import carregar_parametros
from src.event_detector import EventDetector
from src.triagem_agent import TriagemAgent

# Caminhos padrão com fallback para builders-day-rio
DEFAULT_GTFS = os.path.abspath(os.path.join(
    os.path.dirname(__file__), "..", "..", "builders-day-rio", "mobilidade", "referencias", "gtfs_schedule.zip"
))
DEFAULT_GPS = os.path.abspath(os.path.join(
    os.path.dirname(__file__), "..", "..", "builders-day-rio", "mobilidade", "exemplos", "linha-557", "gps.jsonl", "gps.jsonl"
))
DEFAULT_CONFIG = os.path.join(os.path.dirname(__file__), "config", "parametros_eventos.json")

def main():
    parser = argparse.ArgumentParser(description="Detector de Eventos Operacionais SMTR")
    parser.add_argument("--gps", default=DEFAULT_GPS, help="Caminho para arquivo GPS (.jsonl, .jsonl.gz, .jsonl.xz)")
    parser.add_argument("--gtfs", default=DEFAULT_GTFS, help="Caminho para GTFS planejado (zip)")
    parser.add_argument("--config", default=DEFAULT_CONFIG, help="Caminho do arquivo de parâmetros JSON")
    parser.add_argument("--saida-eventos", default="eventos.csv", help="Caminho do CSV de eventos de saída")
    parser.add_argument("--saida-decisoes", default="decisoes.csv", help="Caminho do CSV de decisões de triagem")
    parser.add_argument("--servico", help="Filtra por linha/serviço específico (ex: 557)")
    parser.add_argument("--dia", default="saturday", help="Dia da semana para o GTFS (padrão: saturday)")
    parser.add_argument("--max-minutos", type=int, help="Número máximo de minutos para processar")

    args = parser.parse_args()

    print(f"=== Monitor Inteligente da Mobilidade (SMTR) ===")
    print(f"1. Carregando parâmetros operacionais de: {args.config}")
    cfg = carregar_parametros(args.config)
    print(f"   Limiares carregados com sucesso (Comboio < {cfg['comboio']['max_headway_sec']}s, "
          f"Buraco > {cfg['buraco']['fator_mediana']}x med, Desvio > {cfg['desvio']['min_afastamento_m']}m)")

    print(f"2. Carregando GTFS de: {args.gtfs}")
    gtfs = GTFSLoader(args.gtfs, day=args.dia)
    print(f"   Shapes carregados: {len(gtfs.shapes)} | Pontos: {len(gtfs.stops)} | Terminais: {len(gtfs.terminals)}")

    print(f"3. Inicializando Detector de Eventos...")
    detector = EventDetector(gtfs, config=cfg)

    print(f"4. Processando GPS minuto a minuto a partir de: {args.gps}")
    total_minutos = 0
    total_registros = 0

    for minuto_utc, m_ts, registros in iter_minutos_gps(args.gps):
        if args.servico:
            registros = [r for r in registros if r["servico"] == args.servico]

        detector.processar_minuto(minuto_utc, m_ts, registros)
        total_minutos += 1
        total_registros += len(registros)

        if total_minutos % 15 == 0:
            print(f"   Processados {total_minutos} minutos ({minuto_utc}) | {len(detector.eventos)} eventos detectados...")

        if args.max_minutos and total_minutos >= args.max_minutos:
            print(f"   Limite de {args.max_minutos} minutos atingido.")
            break

    print(f"   Total processado: {total_minutos} minutos, {total_registros} registros de GPS.")
    print(f"5. Eventos operacionais detectados: {len(detector.eventos)}")

    contagem_tipos = collections.Counter(e["tipo"] for e in detector.eventos)
    for tipo, qtd in contagem_tipos.items():
        print(f"   - {tipo}: {qtd}")

    colunas_eventos = [
        "id_evento", "detectado_em", "tipo", "servico", "id_veiculo",
        "stop_id", "descricao", "evidencia", "confianca", "modelo_detector"
    ]
    with open(args.saida_eventos, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=colunas_eventos)
        writer.writeheader()
        for ev in detector.eventos:
            writer.writerow(ev)
    print(f"   -> Salvo em: {args.saida_eventos}")

    print("6. Executando Agente de Triagem (Nível 3)...")
    triagem = TriagemAgent(config=cfg, modelo_triagem="gemini-2.5-flash")
    decisoes = triagem.triar_eventos(detector.eventos)

    avisos = sum(1 for d in decisoes if d["recomendacao"] == "avisar")
    print(f"   Decisões geradas: {len(decisoes)} | Avisar público: {avisos} | Não avisar: {len(decisoes) - avisos}")

    colunas_decisoes = [
        "id_evento", "avaliado_em", "modelo_triagem", "confianca_triagem",
        "recomendacao", "texto_sugerido", "justificativa", "decisao_humana",
        "operador", "decidido_em", "texto_final"
    ]
    with open(args.saida_decisoes, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=colunas_decisoes)
        writer.writeheader()
        for dec in decisoes:
            writer.writerow(dec)
    print(f"   -> Salvo em: {args.saida_decisoes}")
    print("=== Concluído com sucesso! ===")

if __name__ == "__main__":
    main()
