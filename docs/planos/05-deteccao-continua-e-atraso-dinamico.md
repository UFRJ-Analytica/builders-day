# Incremento 05: Detecção Contínua de Eventos em Tempo Real, Fator de Atraso Dinâmico e Loop de Vigília

- **Status:** ✅ Concluído
- **Dependências:** [Incremento 01](./01-eventos-e-triagem-humana.md), [Incremento 02](./02-agente-ciente-de-eventos.md) e [Incremento 03](./03-vigilia-guardiao-e-rota-alternativa.md)
- **Especificações de referência:** [SPEC.md (§1.2, §3.2, §3.3)](../../SPEC.md), [backend/DEFINICAO_EVENTOS.md](../../backend/DEFINICAO_EVENTOS.md), [docs/especificacao.md (RF2.4, D2, P2)](../especificacao.md), [docs/fluxos-agenticos-mobilidade.md (§6 barreira 2 e 7)](../fluxos-agenticos-mobilidade.md)

---

## 1. Problema Identificado (Por que este Incremento é Necessário)

Atualmente, embora `FonteAoVivo` (`backend/previsao/ao_vivo.py`) já atualize o GPS da frota continuamente em segundo plano (ou via replay), existem **três lacunas de operação contínua**:

1. **Detecção de eventos não roda em loop contínuo:** `ServicoTriagem` carrega os eventos estáticos do `bundle.json.gz` apenas na partida do servidor (mais eventos simulados manualmente). Se um **desvio**, **atraso severo**, **buraco de intervalo** ou **viagem que não saiu** acontecer *no meio do caminho*, o sistema não o detecta sozinho a partir do GPS ao vivo/replay.
2. **Fator de atraso dinâmico não dispara alertas nem recalibra vigílias:** `Planejador._fatores(...)` já calcula dinamicamente o fator de lentidão por `shape_id` comparando o tempo real recente com o histórico típico (e `frequencies.txt` dá o intervalo programado), mas esse fator ainda não alimenta continuamente o detector de `atraso` nem reavalia o ETA das vigílias ativas.
3. **Ciclo de vigília depende de gatilho manual (`POST /ciclo`):** Falta um *background worker* periódico (ex: a cada 30–60s) que avance automaticamente o ciclo das vigílias (`PLANEJADA` → `AGUARDANDO` → `ONIBUS_PROXIMO`), detecte quando o ônibus já passou do ponto (Camada 2 do Guardião) e verifique se um evento previamente alertado já se desfez (retratação automática).

---

## 2. O Que Será Feito

### 2.1 Detector Contínuo de Eventos sobre GPS Ao Vivo / Replay (`backend/eventos/detector_continuo.py`)
- Criar um módulo determinístico (código puro, sem LLM) que consome o estado mais recente de `FonteAoVivo` + `Planejador.estado()` a cada **30 segundos** (cumprindo a meta da SMTR de alerta em até 2 min):
  - **Atraso (`atraso`):** monitora continuamente o fator de lentidão por traçado (`fator >= 1.5` de `parametros_eventos.json`, ou veículo retido com `vel < 3 km/h` por $\ge 7\text{ min}$ no traçado, ou intervalo real > intervalo programado em `frequencies.txt` — decisão P2).
  - **Desvio (`desvio`):** monitora veículos com `>= 3` pings consecutivos a mais de `100 m` do shape GTFS ativo por $\ge 120\text{ s}$.
  - **Buraco de Intervalo (`buraco`) e Comboio (`comboio`):** calcula passagens consecutivas nos pontos principais da linha usando a projeção ao longo do traçado e aplica os limiares configuráveis (`< 2 min` comboio; `> 2x mediana` buraco).
  - **Viagem que não saiu (`viagem_nao_saiu`):** verifica veículos retidos no raio de `250 m` do terminal inicial (`stop_sequence = 0`) por mais de `2.5x` o intervalo programado.
- Aplicar **cooldown por `(tipo, servico, stop_id)`** (conforme `parametros_eventos.json`) para não inundar a fila de triagem com alertas duplicados.
- Quando um novo candidato é detectado:
  - Injeta automaticamente na fila do `ServicoTriagem` (`triagem.registrar_candidato_vivo(evento)`).
  - Aciona o **Agente de Triagem (Modelo B)** em segundo plano para já deixar recomendação + texto sugerido prontos para o **Verificador Humano** no Painel CCO (`/app/eventos`).

### 2.2 Monitoramento Contínuo de Vigílias e Mudança no Meio do Caminho (`backend/agente/vigilia.py`)
- Adicionar uma *background thread* (ou `asyncio` task no `lifespan` do FastAPI em `backend/api.py`) rodando a cada **30 segundos**:
  1. Chama `detector_continuo.executar_passo()` → gera novos candidatos e alimenta a Fila CCO.
  2. Chama `motor_vigilia.executar_ciclo(forcar_agora=False)` → dispara automaticamente o **Fluxo 2** quando o relógio entra na janela $T_{\text{partida}} - T_{\text{caminhada}} - 15\text{ min}$.
  3. **Reverificação de ETA no meio do caminho:** para vigílias em `AGUARDANDO` / `ONIBUS_PROXIMO`, compara o novo ETA com o último ETA avisado; se o atraso acumulado crescer acima do limiar (ex: $> 5\text{ min}$ extras), envia atualização de atraso respeitando o cooldown do **Guardião**.
  4. **Detecção física de passagem pelo ponto (Camada 2 do Guardião):** consulta `Planejador.proximos_onibus(...)` para verificar se o veículo notificado já ultrapassou a parada do passageiro; se passou, invalida novos avisos daquele veículo.
  5. **Retratação / Normalização:** se um evento ativo anteriormente alertado desaparecer dos dados de GPS por 2 ciclos seguidos, marca o evento como `normalizado` e avisa (uma única vez) quem ainda estiver `AGUARDANDO`.

### 2.3 Atualização em Tempo Real no Painel CCO (`frontend/src/pages/Internas.tsx`)
- Adicionar polling leve (ex: a cada 10s) em `GET /api/triagem` na tela `/app/eventos` para que novos eventos detectados no meio do caminho apareçam automaticamente na Fila de Triagem do Verificador Humano sem precisar recarregar a página.
- Exibir um badge **"Monitoramento contínuo ativo · último ciclo há Xs"** no cabeçalho do painel CCO.

---

## 3. Arquivos Afetados

| Ação | Arquivo |
| :---: | :--- |
| `[NEW]` | `builders-day/backend/eventos/detector_continuo.py` |
| `[MODIFY]` | `builders-day/backend/eventos/triagem.py` (método `registrar_candidato_vivo` + controle de normalização) |
| `[MODIFY]` | `builders-day/backend/agente/vigilia.py` (detecção de variação de atraso mid-route + Camada 2 passagem física) |
| `[MODIFY]` | `builders-day/backend/api.py` (background worker contínuo no `lifespan` + status em `/api/saude`) |
| `[MODIFY]` | `builders-day/frontend/src/pages/Internas.tsx` (auto-refresh da fila CCO a cada 10s + indicador de ciclo) |
| `[NEW]` | `builders-day/backend/tests/test_detector_continuo.py` |

---

## 4. Critérios de Pronto (Verificação)

1. Com o servidor rodando (ao vivo ou em `REPLAY_GPS`), o worker executa ciclos automáticos a cada 30s sem bloquear requisições HTTP.
2. Um atraso ou desvio surgindo no meio da janela de GPS gera automaticamente um novo card na Fila de Triagem (`/app/eventos`) em até 2 minutos, respeitando cooldown.
3. Uma vigília ativa recebe automaticamente a notificação do Fluxo 2 ao atingir a janela de embarque (sem precisar clicar em "Simular vigília") e recebe aviso de atualização se o atraso crescer significativamente no meio do caminho.
4. Testes unitários (`tests/test_detector_continuo.py`) validando detecção contínua de atraso/desvio, cooldown, variação de ETA e normalização passando 100%.
