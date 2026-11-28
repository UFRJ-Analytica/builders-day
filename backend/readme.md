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
