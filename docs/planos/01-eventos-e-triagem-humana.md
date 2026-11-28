# Incremento 01: Motor de Eventos (Nível 2) + Agente de Triagem (Nível 3) + Verificador Humano

- **Status:** ✅ Concluído
- **Dependências:** Nenhuma (ponto de partida)
- **Especificações de referência:** [SPEC.md (§1.2, §3.3, §7.2, §8)](../../SPEC.md), [backend/DEFINICAO_EVENTOS.md](../../backend/DEFINICAO_EVENTOS.md), [docs/especificacao.md (P3)](../especificacao.md)

---

## 1. Divergência Atacada

1. **Nível 2 incompleto no repositório principal:** Os módulos de detecção de 5 eventos (`comboio`, `buraco`, `desvio`, `atraso`, `viagem_nao_saiu`) e cálculo de confiança configurável foram removidos de `builders-day/backend/` num merge anterior (ainda existem em `builders-day-rio/mobilidade/src/`). Atualmente `backend/mapa.py` só expõe `comboio` e `buraco` estáticos do `bundle.json.gz`, sem confiança nem evidência estruturada.
2. **Nível 3 (Agente de Triagem + Verificador Humano) inexistente:**
   - `backend/api.py` não possui endpoints de triagem nem gera `entregas/decisoes.csv`.
   - `frontend/src/pages/Internas.tsx` (`Eventos`) é apenas uma tabela somente leitura, sem recomendação da IA, sem botões de decisão humana (`Aceitar`, `Ajustar`, `Rejeitar`) e sem indicador de concordância.

---

## 2. O Que Será Feito

### 2.1 Backend — Novo módulo `backend/eventos/triagem.py`
- Criar o pacote `backend/eventos/` (`__init__.py`, `triagem.py`):
  - Carregar parâmetros de `backend/config/parametros_eventos.json`.
  - Ingerir os eventos base do `mapa.py` (`bundle.json.gz`) enriquecendo-os com `id_evento`, `evidencia`, `confianca` e suporte aos 5 tipos (`comboio`, `buraco`, `desvio`, `atraso`, `viagem_nao_saiu`), além de permitir injetar/detectar candidatos de `desvio`, `atraso` e `viagem_nao_saiu` para demonstração e operação ao vivo.
  - Implementar o **Agente de Triagem (Modelo B)** usando `ClienteLLM` (DeepSeek via OpenRouter — modelo distinto do detector por regras, atendendo à exigência da SMTR) com fallback determinístico baseado em `parametros_eventos.json` caso a API esteja indisponível.
  - Persistir toda decisão humana imediatamente em `builders-day/entregas/decisoes.csv` seguindo rigorosamente o schema de `modelo-decisoes.csv`:
    ```csv
    id_evento,avaliado_em,modelo_triagem,confianca_triagem,recomendacao,texto_sugerido,justificativa,decisao_humana,operador,decidido_em,texto_final
    ```
  - Calcular em tempo real:
    - Total avaliados, pendentes, aceitos, ajustados, rejeitados;
    - **Taxa de Concordância IA × Operador** ($\text{aceitou} / \text{total\_decididos} \times 100\%$, meta SMTR $\ge 85\%$).

### 2.2 Backend — Novos Endpoints em `backend/api.py`
- `GET /api/triagem`: retorna lista de eventos com a avaliação da IA de triagem (`modelo_triagem`, `confianca_triagem`, `recomendacao`, `texto_sugerido`, `justificativa`, `decisao_humana`, `texto_final`) e resumo de métricas (incluindo taxa de concordância).
- `POST /api/triagem/{id_evento}/avaliar`: solicita avaliação sob demanda do Agente de Triagem (LLM) para um evento específico.
- `POST /api/triagem/{id_evento}/decidir`: recebe `{ decisao_humana: "aceitou" | "rejeitou" | "ajustou", operador: string, texto_final?: string }`, persiste em `entregas/decisoes.csv` e deixa o evento marcado como **homologado** para consumo pelos Incrementos 02 e 03.
- `POST /api/triagem/simular-evento` *(opcional para demo)*: injeta um candidato realista (ex: desvio bloqueante na linha 557 ou 371) para demonstrar o fluxo Nível 2 → Nível 3 ao vivo.

### 2.3 Frontend — Evolução da Tela `Eventos` em `frontend/src/pages/Internas.tsx` e `frontend/src/api.ts`
- Adicionar tipos e chamadas em `frontend/src/api.ts`: `api.triagem()`, `api.decidirTriagem(...)`, `api.avaliarTriagem(...)`.
- Na tela `Eventos` (`Internas.tsx`), adicionar painel/aba de **Fila de Triagem CCO (Verificador Humano)**:
  - KPI de **Concordância IA × Operador (%)** destacando a meta de 85%, além de contadores de pendentes e homologados.
  - Para cada evento: exibir tipo, linha, confiança, evidência, recomendação da IA (`avisar` / `nao_avisar`), justificativa e campo de texto editável para `texto_final`.
  - Ações de 1 clique para o operador: **`[Aceitar]`**, **`[Ajustar e Homologar]`** e **`[Rejeitar]`**.

---

## 3. Arquivos Afetados

| Ação | Arquivo |
| :---: | :--- |
| `[NEW]` | `builders-day/backend/eventos/__init__.py` |
| `[NEW]` | `builders-day/backend/eventos/triagem.py` |
| `[MODIFY]` | `builders-day/backend/api.py` |
| `[MODIFY]` | `builders-day/frontend/src/api.ts` |
| `[MODIFY]` | `builders-day/frontend/src/pages/Internas.tsx` |
| `[MODIFY]` | `builders-day/frontend/src/pages/AppShell.tsx` (passar nome/papel do operador para `Eventos`) |

---

## 4. Critérios de Pronto (Verificação)

1. `GET /api/triagem` retorna eventos avaliados com recomendação, confiança e justificativa.
2. No frontend (`/app/eventos`), o operador visualiza a fila de triagem, clica em **Aceitar**, **Ajustar** ou **Rejeitar** e vê a **Taxa de Concordância** atualizar instantaneamente.
3. O arquivo `builders-day/entregas/decisoes.csv` é criado/atualizado com as 11 colunas exatas de `modelo-decisoes.csv`.
4. `cd builders-day/frontend && npm run build` conclui sem erros.
