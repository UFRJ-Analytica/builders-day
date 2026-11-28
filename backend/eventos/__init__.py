"""Módulo de eventos operacionais (Nível 2), Detector Contínuo e Agente de Triagem com Verificador Humano (Nível 3)."""
from .detector_continuo import DetectorContinuo
from .triagem import ServicoTriagem, COLUNAS_DECISOES

__all__ = ["DetectorContinuo", "ServicoTriagem", "COLUNAS_DECISOES"]
