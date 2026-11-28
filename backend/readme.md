# Backend

## Modelo de chegada (M1)

Previsão = posição do ônibus projetada no traçado (`shape_id`) + soma dos tempos típicos
de cada trecho entre pontos, aprendidos nas chegadas observadas do histórico (sábados 07, 14 e 21/11, 10h–11h30).
Fora dessa janela, os tempos típicos são corrigidos por um fator ao vivo por traçado
(tempo real / tempo típico dos ônibus que rodaram nele nos últimos 15 min).

```bash
cd backend
# 1. tempos típicos (validação: só 07 e 14/11, porque os exemplos são de 21/11)
python -m previsao.tempos 2026-11-07,2026-11-14 tempos_val.json
python -m previsao.tempos 2026-11-07,2026-11-14,2026-11-21 tempos.json
# 2. validação nos 5 exemplos com o avaliador oficial
python -m previsao.validar tempos_val.json
# 3. previsões para um arquivo de pedidos
python -m previsao.modelo --gps <gps.jsonl.xz> --pedidos <pedidos.csv> --saida previsoes.csv
```

A pasta de dados do desafio é configurada por `MOBILIDADE_DIR` (ver `previsao/config.py`).

### Resultado nos exemplos (dentro de 2 min)

| Linha | Pedidos | Modelo v1 | Linha de base |
| --- | --- | --- | --- |
| 629 | 1158 | 79,4% | 45,2% |
| 557 | 1061 | 81,4% | 38,3% |
| 483 | 708 | 63,6% | 26,1% |
| 867 | 806 | 91,6% | 46,9% |
| 863 | 460 | 74,1% | 42,6% |
| **Total** | **4193** | **79,0%** | ~41% |

Fonte dos dados: SMTR, Prefeitura do Rio de Janeiro.

## Modelo conversacional (OpenRouter + DeepSeek)

`agente/llm.py` faz as requisições ao OpenRouter no formato de chat completions, com suporte a ferramentas.

```bash
cp .env.example .env          # preencha OPENROUTER_API_KEY
python -m agente.llm "Olá"     # teste rápido
```

`executa_com_ferramentas(llm, mensagens, ferramentas, funcoes)` roda o laço do agente:
o modelo pede uma ferramenta, o backend executa a função Python e devolve o resultado, até a resposta final.

## API e agente

```bash
cd backend
pip install -r requirements.txt
cp .env.example .env               # preencha OPENROUTER_API_KEY
uvicorn api:app --host 0.0.0.0 --port 8000
```

| Rota | O que faz |
| --- | --- |
| `GET /api/saude` | Modo (ao vivo ou replay), veículos em memória, última atualização do feed |
| `POST /api/chat` | `{"usuario_id", "mensagem", "lat"?, "lon"?}` → `{"resposta"}`. `lat`/`lon` = localização atual (origem A) |
| `GET /api/rotas` | `lat_a, lon_a, lat_b, lon_b, horario?, linhas?` → opções diretas e com uma baldeação, próximos ônibus |
| `GET /api/geocodificar` | `endereco` → lista de `{nome, lat, lon}` (Nominatim/OpenStreetMap) |
| `GET /api/usuarios/{id}` | Perfil e pedidos registrados |

- **GPS ao vivo:** o backend lê o feed GTFS-Realtime da SMTR a cada 30 s e guarda 30 min por veículo.
  A API `its.mobilidade.rio` estava devolvendo erro 500 em 28/11, por isso o feed GTFS-RT é a fonte.
- **Replay:** `REPLAY_GPS=<arquivo .jsonl.gz> REPLAY_INICIO=2026-11-21T13:20:00Z` usa um arquivo gravado com horário simulado.
- **Deploy:** o backend precisa do GTFS. Copie `gtfs_schedule.zip` para `backend/data/` (ou defina `GTFS_ZIP`).
  Na primeira subida ele monta o cache da rede (~20 s). `backend/data/modelo/tempos.json` já vem no repositório.

---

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
