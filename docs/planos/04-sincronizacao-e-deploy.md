# Incremento 04: Sincronização Web ↔ WhatsApp, Testes Automatizados e Validação de Deploy

- **Status:** ✅ Concluído
- **Dependências:** [Incremento 01](./01-eventos-e-triagem-humana.md), [Incremento 02](./02-agente-ciente-de-eventos.md) e [Incremento 03](./03-vigilia-guardiao-e-rota-alternativa.md)
- **Especificações de referência:** [SPEC.md (§7, §8, §9)](../../SPEC.md), [builders-day-rio/README.md (Regras de Deploy e Rubrica)](../../../builders-day-rio/README.md)

---

## 1. Divergência Atacada

1. **Perfil fragmentado entre Web e WhatsApp:** `frontend/src/pages/Internas.tsx` (`Configuracoes`) salva nome, endereço, celular e preferências apenas no `localStorage` do navegador e em `POST /api/clientes` (lista separada em `mapa.py`), sem refletir no perfil do agente em `backend/data/usuarios.json`.
2. **Cobertura de testes dos novos fluxos:** É necessário garantir testes automatizados para o Guardião Determinístico, Triagem Humana (`decisoes.csv`) e correlação de rota alternativa antes do deploy final.
3. **Validação do servidor unificado e deploy:** Conferir se o `Dockerfile` (`uvicorn api:app`) empacota corretamente `backend/eventos/`, `backend/agente/vigilia.py`, `frontend/dist` e `whatsapp_interface/dist` sem quebrar o healthcheck `/api/health`.

---

## 2. O Que Será Feito

### 2.1 Sincronização de Perfil Web ↔ Agente
- Atualizar `POST /api/clientes` (ou criar `POST /api/usuarios/{uid}/perfil` em `backend/api.py`) para sincronizar o perfil salvo na aba `Configurações` da Web diretamente com `usuarios.json` do agente conversacional.
- No link **"Assistente"** da barra lateral da Web (`frontend/src/pages/AppShell.tsx`), passar o `nome` e `usuario_id` na query string do `/whatsapp/` para que o assistente já reconheça o passageiro e suas preferências cadastradas.

### 2.2 Suite de Testes Automatizados (`backend/tests/test_vigilia_triagem.py`)
- Criar testes unitários cobrindo:
  1. `GuardiaoJornada`: bloqueio garantido nos estados `EMBARCADO`, `CONCLUIDA`, `CANCELADA`, TTL expirado e cooldown anti-spam, com registro do motivo.
  2. `Triagem`: avaliação de eventos, registro de `aceitou` / `ajustou` / `rejeitou`, validação das 11 colunas de `entregas/decisoes.csv` e cálculo exato da taxa de concordância.
  3. Fluxo 3 (Evento Homologado → Rota Alternativa): confirmar que um evento homologado na linha monitorada gera sugestão excluindo a linha bloqueada e respeita o Guardião por usuário.

### 2.3 Validação de Build, Deploy e Roteiro de Demo (6 min)
- Verificar `Dockerfile` e `railway.json` (confirmar que `COPY backend ./backend` inclui `eventos/`, `agente/vigilia.py` e `config/parametros_eventos.json`, e que o diretório `entregas/` existe para escrita de `decisoes.csv`).
- Rodar builds completos de `frontend` e `whatsapp_interface` e subir `uvicorn api:app` localmente para teste ponta a ponta.
- Atualizar o `README.MD` da raiz com o exemplo pronto de teste para os jurados (Regra 6 do Builders Day: *"Indique o que fazer, qual entrada usar e onde conferir o resultado"*).

---

## 3. Arquivos Afetados

| Ação | Arquivo |
| :---: | :--- |
| `[NEW]` | `builders-day/backend/tests/test_vigilia_triagem.py` |
| `[MODIFY]` | `builders-day/backend/api.py` |
| `[MODIFY]` | `builders-day/frontend/src/pages/AppShell.tsx` |
| `[MODIFY]` | `builders-day/frontend/src/pages/Internas.tsx` |
| `[MODIFY]` | `builders-day/Dockerfile` (se necessário ajuste de diretórios) |
| `[MODIFY]` | `builders-day/README.MD` |

---

## 4. Critérios de Pronto (Verificação)

1. `cd builders-day/backend && py -3.11 -m unittest discover -s tests` — 100% dos testes passando.
2. `cd builders-day/frontend && npm run build` — build verde.
3. `cd builders-day/whatsapp_interface && npm run typecheck && npm test && npm run build` — todos os testes e build verdes.
4. Teste ponta a ponta em servidor único (`uvicorn api:app`) passando pelos 3 fluxos + Verificador Humano + Guardião + `decisoes.csv`.
