# Incrementos 06 e 07: Permissão Exclusiva de Gestor, Integração de "Casa", Simulação no Chat e Vigília Persistente

- **Status:** ✅ Concluído
- **Especificações de referência:** [SPEC.md](../../SPEC.md), [COMO_RODAR.md](../../COMO_RODAR.md)

## Resumo do Entregue
1. **Apenas Gestores podem aceitar, ajustar ou rejeitar eventos:**
   - Backend (`backend/api.py`): `POST /api/triagem/{id}/decidir` valida `papel == "gestor"` e retorna `HTTP 403 Forbidden` para qualquer outro papel.
   - Frontend (`frontend/src/pages/Internas.tsx`): quando logado como `cliente`, `/app/eventos` entra em modo **Alertas da sua Região e Linhas** (somente leitura, exibindo apenas eventos homologados pelo CCO, sem botões de triagem).
2. **Integração do endereço de "Casa" (`Cadastro.tsx`, `AppShell.tsx`, `Internas.tsx`, `agente.py`):**
   - `casa_lat`, `casa_lon`, `bairro`, `logradouro`, `linhas_preferidas`, `horario_ida` e `horario_volta` são sincronizados automaticamente em `POST /api/usuarios/{uid}/perfil`.
   - O agente conhece a casa do passageiro como origem padrão (quando ele diz *"de casa"* ou sem GPS).
   - A visão Cliente em `/app/eventos` calcula a distância Haversine até a casa e destaca badges **`A X m da sua casa`** e **`Sua linha`**.
3. **Simulação de Evento na Rota no Chatbot (`whatsapp_interface/` + `api.py`):**
   - Botão **`Simular evento na rota`** no topo do WhatsApp chama `POST /api/vigilias/{uid}/simular-evento`, cria um desvio na linha/casa do passageiro, homologa como `CCO (Simulação Demo)` em `decisoes.csv` e dispara imediatamente a proposta de rota alternativa + `quicks` no chat.
4. **Vigília Confiável e Visível (`vigilia.py`, `agente.py`, `whatsapp_interface/src/App.tsx`):**
   - Persistência das vigílias em `backend/data/vigilias.json`.
   - Criação automática da vigília ao planejar viagem (para "agora" ou horário marcado) e fallback automático para `MODO_MOCK` se `OPENROUTER_API_KEY` não estiver definida.
   - Faixa de status ao vivo no topo do WhatsApp exibindo linha monitorada, estado (`AGUARDANDO`, `ONIBUS_PROXIMO`, `EMBARCADO`, `CANCELADA`) e contador de avisos suprimidos pelo **Guardião**.
