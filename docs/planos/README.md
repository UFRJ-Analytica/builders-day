# Planos Incrementais de Alinhamento — Monitor Inteligente da Mobilidade

Esta pasta organiza o plano de ação incremental para alinhar o código atual do repositório `builders-day/` às especificações estabelecidas em:
- [SPEC.md](../../SPEC.md) (Especificação Integrada v2.0 com Verificador Humano)
- [docs/especificacao.md](../especificacao.md) (Requisitos M1–M4 e Decisões D1–D15 / P1–P3)
- [docs/fluxos-agenticos-mobilidade.md](../fluxos-agenticos-mobilidade.md) (Elenco de Agentes, Máquina de Estados e Guardião)
- [backend/DEFINICAO_EVENTOS.md](../../backend/DEFINICAO_EVENTOS.md) (5 Eventos Operacionais, Confiança e Triagem Nível 3)

---

## 1. Painel de Progresso Incremental

| # | Incremento | Arquivo | Foco Principal | Status |
| :---: | :--- | :--- | :--- | :---: |
| **01** | Eventos (Nível 2) + Triagem (Nível 3) + Verificador Humano | [01-eventos-e-triagem-humana.md](./01-eventos-e-triagem-humana.md) | Restaurar 5 eventos, IA de Triagem (Modelo B), Fila CCO na Web e `decisoes.csv` | ✅ Concluído |
| **02** | Agente Ciente de Eventos & Planejador | [02-agente-ciente-de-eventos.md](./02-agente-ciente-de-eventos.md) | Tool `consultar_eventos_ativos` no Agente e ponderação de eventos em `rotas.py` | ✅ Concluído |
| **03** | Vigília Proativa, Guardião e Rota Alternativa | [03-vigilia-guardiao-e-rota-alternativa.md](./03-vigilia-guardiao-e-rota-alternativa.md) | Máquina de Estados, Guardião Determinístico anti-spam, push/polling e `quicks` no WhatsApp | ✅ Concluído |
| **04** | Sincronização Web ↔ WhatsApp, Testes e Deploy | [04-sincronizacao-e-deploy.md](./04-sincronizacao-e-deploy.md) | Unificar perfil de usuário, testes automatizados, checagem do `Dockerfile` e roteiro de demo | ✅ Concluído |
| **05** | Detecção Contínua de Eventos e Atraso Dinâmico | [05-deteccao-continua-e-atraso-dinamico.md](./05-deteccao-continua-e-atraso-dinamico.md) | Worker contínuo (30s) sobre GPS ao vivo/replay, fator de atraso dinâmico, passagem física e auto-refresh CCO | ✅ Concluído |
| **06–07** | Gestor Exclusivo, Casa, Simulador no Chat e Vigília Persistente | [06-gestor-casa-vigilia.md](./06-gestor-casa-vigilia.md) | Restrição HTTP 403/UI para gestor, integração de "casa" no Agente/Eventos, botão simular evento no chat e barra de status da vigília | ✅ Concluído |

---

## 2. Matriz de Divergências (Código Atual vs. Especificações)

| Área / Requisito | Especificado | Estado Atual no Código | Situação |
| :--- | :--- | :--- | :---: |
| **M1. Previsão de Chegada (ETA)** | Modelo preditivo sobre `shape_id`, tempos históricos e GPS ao vivo/replay. | Implementado em `backend/previsao/` (`modelo.py`, `tempos.py`, `ao_vivo.py`) e CSVs em `entregas/`. | ✅ Alinhado |
| **M3. Planejamento de Rotas A→B** | Diretas + 1 baldeação, preferências e **eventos ativos**. | `backend/previsao/rotas.py` faz busca direta + 1 baldeação + preferência de linha, mas **ignora eventos operacionais**. | ⚠️ Parcial |
| **M2. Detector de Eventos (Nível 2)** | 5 tipos (`comboio`, `buraco`, `desvio`, `atraso`, `viagem_nao_saiu`), evidência e confiança configuráveis. | Arquivos de detecção foram removidos de `builders-day/backend/` no merge anterior (existem em `builders-day-rio/mobilidade/src/`). `backend/mapa.py` só expõe `comboio` e `buraco` estáticos do `bundle.json.gz`. | ❌ Divergente |
| **Nível 3. Triagem IA + Verificador Humano** | Segundo modelo avalia cada evento; **operador humano** aceita/rejeita/ajusta na Web e grava em `decisoes.csv` (meta $\ge 85\%$). | **Ausente.** Sem endpoints de triagem em `api.py`; `frontend/src/pages/Internas.tsx` (`Eventos`) é somente leitura; `whatsapp_interface/src/App.tsx` tem `humanApproval: false` (e `useConversation.ts` mantém endpoint legado `/api/copiloto/sugerir`). | ❌ Ausente |
| **Fluxo 1. Agente Conversacional (Pull)** | Colher A, B, horário, preferências, planejar e ativar vigília com `quicks`. | Implementado em `backend/agente/agente.py` (DeepSeek/OpenRouter com 4 tools) conectado a `whatsapp_interface/src/chat/mobilidade.ts`, mas sem `quicks` e sem consulta a eventos. | ⚠️ Parcial |
| **Fluxo 2. Vigília Proativa + Guardião** | Máquina de estados (`PLANEJADA` → `AGUARDANDO` → `EMBARCADO`), disparo em $T - 15\text{ min}$ e Guardião determinístico anti-spam. | **Ausente.** `registrar_pedido` apenas dá append em `usuarios.json` e nada dispara depois. Sem máquina de estados, sem Guardião, sem polling/push no WhatsApp. | ❌ Ausente |
| **Fluxo 3. Eventos Bloqueantes & Rota Alternativa** | Evento homologado bloqueando vigília dispara recálculo de rota alternativa (excluindo linha afetada) + confirmação do passageiro. | **Ausente.** Nenhuma correlação entre eventos e vigílias ativas nem proposta automática de rota alternativa. | ❌ Ausente |
| **Sincronização Web ↔ WhatsApp** | Perfil e preferências compartilhados entre Web e agente conversacional. | Web salva em `localStorage` + `POST /api/clientes` (lista separada em `mapa.py`), desconectado de `backend/data/usuarios.json`. | ❌ Divergente |

---

## 3. Onde o Fluxo Agêntico NÃO Está Presente (Impacto na Rubrica: 20 pts)

Hoje, o fluxo agêntico existe **apenas no Fluxo 1 (Consulta sob demanda / pull)** dentro de `backend/agente/agente.py`. Ele está ausente em **4 pontos críticos**:

1. **Triagem de Eventos (Nível 3 — Agente Avaliador + Verificador Humano):** Nenhum segundo modelo revisa os eventos do detector nem solicita decisão humana com registro auditável (`decisoes.csv`). → *Resolvido no Incremento 01.*
2. **Consciência de Eventos no Chat Sob Demanda:** O agente conversacional recomenda linhas sem consultar se existe desvio, atraso ou buraco ativo nelas. → *Resolvido no Incremento 02.*
3. **Monitoramento Proativo de Vigílias (Fluxo 2 — Agente Sentinela + Guardião):** O agente encerra sua atuação ao gravar o pedido no JSON; não acompanha o relógio nem suprime avisos pós-embarque. → *Resolvido no Incremento 03.*
4. **Mitigação de Eventos Bloqueantes (Fluxo 3 — Agente de Contingência):** Não há agente reagindo a eventos homologados para recalcular rotas alternativas e notificar passageiros afetados com confirmação rápida. → *Resolvido no Incremento 03.*

---

## 4. Ordem de Execução e Dependências

```mermaid
flowchart LR
    I1["01. Eventos & Triagem Humana (CCO)"] --> I2["02. Agente Ciente de Eventos"]
    I1 --> I3["03. Vigília, Guardião & Rota Alternativa"]
    I2 --> I3
    I3 --> I4["04. Sincronização, Testes & Deploy"]
    I4 --> I5["05. Detecção Contínua & Atraso Dinâmico"]
```
