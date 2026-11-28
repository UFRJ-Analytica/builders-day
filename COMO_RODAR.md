# Como Rodar e Testar o Monitor Inteligente da Mobilidade

Este guia explica passo a passo como subir o sistema completo localmente (Web + Mapa + Painel CCO de Triagem Humana + WhatsApp Simulado + Backend Agêntico), tanto em **Modo Mock** (sem precisar de chave de API) quanto em **Modo Real com LLM (OpenRouter / DeepSeek)**.

---

## Pré-requisitos

- **Python 3.11+** (`py -3.11` no Windows ou `python3` no Linux/macOS)
- **Node.js 20+** e `npm`

---

## Opção 1 — Teste Rápido no Terminal (Script Mock E2E, < 2 segundos)

Ideal para validar os 3 fluxos, o Verificador Humano (`decisoes.csv`), a Rota Alternativa e o Guardião Determinístico **sem subir servidor e sem chave de API**:

```powershell
cd builders-day\backend
py -3.11 demo_mock.py
```

Para rodar toda a suíte de testes unitários automatizados:

```powershell
cd builders-day\backend
py -3.11 -m unittest discover -s tests -v
```

---

## Opção 2 — Rodar o Sistema Completo no Navegador (Modo Mock — Sem Chave de API)

Permite testar a interface Web (Mapa + Painel CCO `/app/eventos`) e o WhatsApp Simulado (`/whatsapp/`) integrados em tempo real **sem precisar configurar `OPENROUTER_API_KEY`**:

### Passo 1: Compilar os Frontends (uma única vez)
```powershell
cd builders-day\frontend
npm install
npm run build

cd ..\whatsapp_interface
npm install
npm run build
```

### Passo 2: Subir o Servidor Unificado em Modo Mock
No PowerShell:
```powershell
cd builders-day\backend
$env:MODO_MOCK = "1"
py -3.11 -m uvicorn api:app --host 0.0.0.0 --port 8000
```

> **Dica (Linux/macOS):** `MODO_MOCK=1 uvicorn api:app --host 0.0.0.0 --port 8000`

### Passo 3: Acessar no Navegador
- **Portal Web (Mapa + Painel CCO / Verificador Humano):** `http://localhost:8000/`
- **WhatsApp Simulado (Passageiro + Assistente):** `http://localhost:8000/whatsapp/`
- **Healthcheck da API:** `http://localhost:8000/api/saude`

---

## Opção 3 — Rodar com LLM Real (DeepSeek via OpenRouter)

1. Copie `builders-day/backend/.env.example` para `builders-day/backend/.env` e preencha sua chave:
   ```env
   OPENROUTER_API_KEY=sk-or-v1-sua-chave-aqui
   OPENROUTER_MODEL=deepseek/deepseek-v4.1-flash-1017
   ```
2. Suba o servidor **sem** `MODO_MOCK`:
   ```powershell
   cd builders-day\backend
   Remove-Item Env:MODO_MOCK -ErrorAction SilentlyContinue
   py -3.11 -m uvicorn api:app --host 0.0.0.0 --port 8000
   ```

---

## Roteiro de Teste Ponta a Ponta (Passo a Passo no Navegador)

Siga esta sequência para validar todos os fluxos da especificação (`SPEC.md`):

1. **Fluxo 1 — Criar Vigília no WhatsApp:**
   - Abra `http://localhost:8000/whatsapp/`.
   - Digite: *"Quero ir de Copacabana para o Centro às 14h, prefiro a linha 557"*.
   - O assistente responde com a previsão, verifica eventos ativos e cria a **Vigília** para a linha `557`.

2. **Fluxo 2 — Notificação Proativa de Chegada:**
   - No topo do WhatsApp simulado, clique no botão **`Simular vigília`**.
   - Em até 3 segundos, chega uma mensagem proativa com a previsão de chegada da linha `557` e os botões rápidos **`[Já peguei]`** e **`[Não vou mais]`**. *(Não clique em "Já peguei" ainda para testar o Fluxo 3!)*

3. **Fluxo 3 — Verificador Humano (CCO) + Rota Alternativa:**
   - Em outra aba, abra `http://localhost:8000/`, entre como **Gestor** e clique em **Eventos** (`/app/eventos`).
   - Localize o card de **Desvio** da linha **`557`** (ou clique em **`+ Simular desvio (557)`**).
   - Opcionalmente clique em **`Reavaliar com LLM`** (quando com OpenRouter ativo) ou edite o texto sugerido.
   - Clique em **`Aceitar IA`** (ou **`Ajustar e Homologar`**).
   - Observe:
     - O KPI **Concordância IA × Operador** atualiza na hora.
     - O arquivo `builders-day/entregas/decisoes.csv` é gravado no formato oficial da SMTR.
   - Volte à aba do WhatsApp (`http://localhost:8000/whatsapp/`): em até 3 segundos, o passageiro recebe automaticamente o **Alerta Homologado pelo CCO** + **Rota Alternativa sugerida** (ex: Linha `550`) com botões **`[Mudar para 550]`**, **`[Manter 557]`** e **`[Já peguei]`**.

4. **Guardião Determinístico (Anti-Spam Pós-Embarque):**
   - Clique em **`[Já peguei]`** no WhatsApp.
   - O estado da vigília muda para `EMBARCADO`.
   - Clique novamente em **`Simular vigília`** no topo: **nenhuma nova mensagem chega**, e o bloqueio fica auditável em `http://localhost:8000/api/vigilias` (campo `suprimidas_guardiao` com `motivo_guardiao: "STATUS_EMBARCADO"`).
