"""Caminhos de dados. Ajuste com variáveis de ambiente se a pasta do desafio estiver em outro lugar."""
import os

AQUI = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.dirname(AQUI)

MOBILIDADE_DIR = os.environ.get(
    "MOBILIDADE_DIR",
    r"C:\Users\marce\Documents\UFRJ\taicor_hkt\builders-day-rio-main\builders-day-rio-main\mobilidade",
)
_GTFS_LOCAL = os.path.join(BACKEND, "data", "gtfs_schedule.zip")  # para o deploy: copie o zip para cá
GTFS_ZIP = os.environ.get("GTFS_ZIP") or (_GTFS_LOCAL if os.path.exists(_GTFS_LOCAL) else
                                          os.path.join(MOBILIDADE_DIR, "referencias", "gtfs_schedule.zip"))
CACHE_DIR = os.environ.get("CACHE_DIR", os.path.join(BACKEND, "data", "cache"))
MODELO_DIR = os.environ.get("MODELO_DIR", os.path.join(BACKEND, "data", "modelo"))
