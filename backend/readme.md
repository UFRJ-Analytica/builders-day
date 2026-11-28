# Backend: Monitor Inteligente da Mobilidade (SMTR)

Módulo backend responsável pelo **Detector de Eventos Operacionais (Nível 2)** e pelo **Agente de Triagem Inteligente (Nível 3)** para o transporte público municipal do Rio de Janeiro.

---

## Estrutura do Backend

```
backend/
├── config/
│   └── parametros_eventos.json   # TODOS os limiares e valores de confiança alteráveis
├── src/
│   ├── gtfs_loader.py            # Carregamento e indexação espacial do GTFS planejado
│   ├── gps_cleaner.py            # Saneamento e deduplicação de GPS baseado em DADOS.md
│   ├── config.py                 # Módulo de acesso e persistência dos parâmetros
│   ├── confidence.py             # Motor analítico e auditável de cálculo do grau de confiança
│   ├── event_detector.py         # Motor de simulação e detecção minuto a minuto dos 5 eventos
│   └── triagem_agent.py          # Agente de triagem (IA) com recomendação, textos e decisão CCO
├── tests/
│   └── test_detector.py          # Suite de testes unitários automatizados
├── detectar_eventos.py           # CLI principal de execução
├── DEFINICAO_EVENTOS.md          # Especificação detalhada dos 5 eventos e valores de referência
└── README.md                     # Guia de uso e operação
```

---

## Como Executar

### 1. Execução Padrão (Exemplo na Linha 557)
A partir da pasta `builders-day/backend`:
```bash
py -3.11 detectar_eventos.py --gps ../../builders-day-rio/mobilidade/exemplos/linha-557/gps.jsonl/gps.jsonl \
                           --gtfs ../../builders-day-rio/mobilidade/referencias/gtfs_schedule.zip \
                           --config config/parametros_eventos.json \
                           --saida-eventos ../EVENTOS.CSV \
                           --saida-decisoes decisoes.csv
```

### 2. Executando em Outras Linhas ou Casos
```bash
# Caso Principal
py -3.11 detectar_eventos.py --gps ../../builders-day-rio/mobilidade/caso-principal/gps-sabado-a.jsonl.xz \
                           --gtfs ../../builders-day-rio/mobilidade/referencias/gtfs_schedule.zip

# Linha 629
py -3.11 detectar_eventos.py --gps ../../builders-day-rio/mobilidade/exemplos/linha-629/gps.jsonl.gz
```

---

## Como Alterar Valores de Confiança e Limiares

Todos os parâmetros estão em [config/parametros_eventos.json](config/parametros_eventos.json).

Para alterar:
- **Base de confiança de um evento**: modifique `"<evento>.confianca.base"` (ex: alterar comboio de `0.85` para `0.90`).
- **Penalidades de telemetria**: modifique em `"qualidade_sinal_e_penalidades"` (ex: `penalidade_relogio_descalibrado`, `taxa_persistencia_k`).
- **Limiar de envio ao passageiro**: modifique `"<evento>.min_confianca_avisar"` (ex: para buraco, padrão `0.65`).
- **Política de envio**: altere `"<evento>.politica_envio_publico"` entre `"avisar"` e `"nao_avisar"`.

---

## Testes Automatizados

Para rodar a suite de testes:
```bash
py -3.11 tests/test_detector.py
```
