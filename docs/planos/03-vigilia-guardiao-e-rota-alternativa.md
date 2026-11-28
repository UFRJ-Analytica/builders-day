# Incremento 03: Vigília Proativa, Guardião Determinístico e Rota Alternativa no WhatsApp (Fluxos 2 e 3)

- **Status:** ✅ Concluído
- **Dependências:** [Incremento 01](./01-eventos-e-triagem-humana.md) e [Incremento 02](./02-agente-ciente-de-eventos.md)
- **Especificações de referência:** [SPEC.md (§3.2, §3.3, §4)](../../SPEC.md), [docs/fluxos-agenticos-mobilidade.md (§5 Fluxo C, §7, §8)](../fluxos-agenticos-mobilidade.md)

---

## 1. Divergência Atacada

1. **Fluxo 2 (Notificação Proativa Perto do Horário) inexistente:** Em `backend/agente/agente.py`, `registrar_pedido` apenas adiciona o pedido a `usuarios.json` e encerra. Não há máquina de estados da jornada nem disparo proativo.
2. **Guardião Determinístico ausente:** Não existe proteção *fail-closed* contra envio de mensagens após o passageiro embarcar (`EMBARCADO`), após o ônibus já ter passado do ponto ou por duplicação/spam.
3. **Fluxo 3 (Evento Bloqueante → Rota Alternativa) inexistente:** Quando o Verificador Humano aprova um evento no Painel CCO, nada correlaciona quais passageiros têm vigília naquela linha nem dispara proposta de rota alternativa.
4. **WhatsApp apenas reativo e sem `quicks`:** `whatsapp_interface/src/chat/mobilidade.ts` só responde quando o usuário digita algo (pull), não faz polling de notificações proativas e não renderiza botões rápidos (`[Peguei]`, `[Mudar de rota]`, `[Parar]`).

---

## 2. O Que Será Feito

### 2.1 Backend — Novo módulo `backend/agente/vigilia.py`
- **Máquina de Estados da Jornada (`EstadoJornada`):**
  - `PLANEJADA` → `AGUARDANDO` → `ONIBUS_PROXIMO` → `EMBARCADO` → `CONCLUIDA`
  - Transições secundárias: `PERDEU`, `CANCELADA`, `EXPIRADA`.
- **Guardião Determinístico (`GuardiaoJornada` — 100% código puro, sem LLM):**
  - Método `validar_envio(vigilia, mensagem, agora) -> (permitido: bool, motivo: str)` verificando:
    1. Estado permite envio? (`EMBARCADO`, `CONCLUIDA`, `CANCELADA`, `EXPIRADA` → bloqueia com `STATUS_<ESTADO>`).
    2. Vigília dentro da validade (TTL)?
    3. Veículo notificado já ultrapassou a parada de embarque (quando aplicável)?
    4. Cooldown anti-spam / deduplicação por tipo de mensagem respeitado?
  - Mantém log auditável de todas as **mensagens suprimidas** (`suprimidas[]` com timestamp, `usuario_id`, `id_vigilia`, `motivo_guardiao`).
- **Motor de Vigília (`MotorVigilia`):**
  - `criar_vigilia(uid, origem, destino, horario_partida, linha, stop_id_embarque, ...)`: chamada automaticamente pelo `registrar_pedido` do agente.
  - `executar_ciclo(uid=None, forcar_agora=False)`: verifica vigílias cuja janela $T_{\text{disparo}} = T_{\text{partida}} - T_{\text{caminhada}} - 15\text{ min}$ foi atingida, consulta ETA no `Planejador`, valida com `GuardiaoJornada` e enfileira notificação proativa com `quicks: ["Já peguei", "Não vou mais"]`.
  - `processar_evento_homologado(decisao)`: disparado quando o Verificador Humano aprova/ajusta um evento (`avisar`) no Incremento 01:
    - Encontra todas as vigílias ativas impactadas pela linha afetada.
    - Invoca `planejador.planeja(..., linhas_evitadas={servico})` para obter a melhor **rota alternativa**.
    - Valida envio com `GuardiaoJornada` (por usuário!).
    - Enfileira mensagem proativa contendo o `texto_final` homologado pelo CCO + detalhes da rota alternativa + `quicks: ["Mudar de rota", "Manter original", "Já peguei"]`.
  - `aplicar_acao_usuario(uid, acao)`: processa `peguei` (muda estado para `EMBARCADO` e para avisos), `mudar_rota` (atualiza a vigília para a rota alternativa proposta) e `parar` (`CANCELADA`).

### 2.2 Backend — Novos Endpoints em `backend/api.py` e Integração em `agente.py`
- Conectar `registrar_pedido` em `agente.py` ao `MotorVigilia.criar_vigilia(...)` e adicionar a tool `atualizar_status_vigilia`.
- Expor no `backend/api.py`:
  - `GET /api/notificacoes/{usuario_id}`: retorna e consome notificações proativas pendentes (cada uma com `texto`, `quicks`, `tipo`) + estado atual da vigília e log de mensagens suprimidas pelo Guardião.
  - `POST /api/vigilias/{usuario_id}/acao`: executa `peguei` | `mudar_rota` | `parar`.
  - `POST /api/vigilias/{usuario_id}/ciclo`: gatilho explícito (para demo ao vivo) que avança o ciclo de vigília e dispara a previsão proativa imediatamente sem precisar aguardar 15 minutos reais.
- Conectar `POST /api/triagem/{id_evento}/decidir` (Incremento 01) para chamar `motor_vigilia.processar_evento_homologado(decisao)` quando a decisão humana aprovar o aviso.

### 2.3 Frontend WhatsApp — Push/Polling e `quicks` em `whatsapp_interface/`
- Atualizar `whatsapp_interface/src/chat/useConversation.ts`:
  - Adicionar método `receberProativa(replies: AgentReply[])` na `ConversationApi` para injetar mensagens da empresa (`from: "empresa"`) com `quicks` quando chegarem notificações do backend.
  - Remover referência legada não utilizada do `/api/copiloto/sugerir` (Desenrola.IA).
- Atualizar `whatsapp_interface/src/chat/mobilidade.ts` e `whatsapp_interface/src/App.tsx`:
  - Fazer polling leve (a cada 3s) em `GET /api/notificacoes/{usuario_id}` e empurrar novas notificações proativas + `quicks` na conversa.
  - Quando o usuário clicar num `quick` de ação (`peguei`, `mudar_rota`, `parar`), encaminhar para `POST /api/vigilias/{usuario_id}/acao` (e exibir a confirmação imediata).
  - Adicionar um botão discreto na topbar da simulação: **`Simular horário da vigília`** (chama `POST /api/vigilias/{usuario_id}/ciclo`) para facilitar a demonstração ao vivo para o júri.

---

## 3. Arquivos Afetados

| Ação | Arquivo |
| :---: | :--- |
| `[NEW]` | `builders-day/backend/agente/vigilia.py` |
| `[MODIFY]` | `builders-day/backend/agente/agente.py` |
| `[MODIFY]` | `builders-day/backend/api.py` |
| `[MODIFY]` | `builders-day/whatsapp_interface/src/chat/useConversation.ts` |
| `[MODIFY]` | `builders-day/whatsapp_interface/src/chat/mobilidade.ts` |
| `[MODIFY]` | `builders-day/whatsapp_interface/src/App.tsx` |

---

## 4. Critérios de Pronto (Verificação)

1. Passageiro cadastra viagem no WhatsApp → vigília é criada em estado `AGUARDANDO`.
2. Ao acionar o ciclo de vigília, o passageiro recebe automaticamente a previsão de chegada com botões `[Já peguei]` e `[Não vou mais]`.
3. Operador CCO homologa um desvio/buraco na linha monitorada (em `/app/eventos`) → passageiro recebe automaticamente no WhatsApp o alerta homologado + proposta de rota alternativa com `[Mudar de rota]`.
4. Passageiro clica em `[Já peguei]` → estado muda para `EMBARCADO` → novos disparos são **suprimidos pelo Guardião** e registrados no log de supressões.
5. `cd builders-day/whatsapp_interface && npm run typecheck && npm test && npm run build` passa sem erros.
