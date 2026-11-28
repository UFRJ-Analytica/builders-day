# Incremento 02: Consciência de Eventos no Agente Conversacional e no Planejador

- **Status:** ✅ Concluído
- **Dependências:** [Incremento 01](./01-eventos-e-triagem-humana.md) (serviço de eventos/triagem disponível no backend)
- **Especificações de referência:** [SPEC.md (§3.1, §4.1)](../../SPEC.md), [docs/especificacao.md (RF3.3, RF4.2)](../especificacao.md), [docs/fluxos-agenticos-mobilidade.md (§4)](../fluxos-agenticos-mobilidade.md)

---

## 1. Divergência Atacada

1. **Agente "cego" para eventos operacionais:** `backend/agente/agente.py` só dispõe de 4 ferramentas (`geocodificar_endereco`, `planejar_viagem`, `salvar_preferencias`, `registrar_pedido`). Ele recomenda linhas sem verificar se há desvio, atraso severo ou buraco de intervalo ativo.
2. **Planejador ignora eventos:** `backend/previsao/rotas.py` calcula o custo apenas por caminhada + espera + tempo típico de viagem, sem sinalizar nem penalizar linhas com eventos bloqueantes homologados pelo CCO.

---

## 2. O Que Será Feito

### 2.1 Backend — Integração de Eventos no `Planejador` (`backend/previsao/rotas.py`)
- Permitir passar `linhas_evitadas: set[str] | None = None` diretamente em `Planejador.planeja(...)` (hoje o filtro de evitadas só é aplicado depois no `agente.py`, desperdiçando cotas de busca quando uma linha está bloqueada).
- Permitir anexar eventos ativos/homologados às pernas retornadas (ex: campo `eventos_ativos: [...]` por perna), para que tanto a API `/api/rotas` quanto o agente recebam automaticamente o contexto de anomalias daquela linha.

### 2.2 Backend — Nova Ferramenta e Prompt em `backend/agente/agente.py`
- Injetar a referência do serviço de triagem/eventos no `Agente(planejador, triagem=...)`.
- Adicionar a ferramenta `consultar_eventos_ativos` em `FERRAMENTAS`:
  - Parâmetros: `linhas: list[str]` (ex: `["557", "371"]`).
  - Retorno: lista de eventos homologados pelo Verificador Humano (e candidatos de alta confiança) contendo `tipo`, `servico`, `texto_final` (ou `descricao`), `confianca` e `homologado: bool`.
- Atualizar `resume_planejamento(res)` para incluir os eventos ativos detectados nas pernas das opções.
- Atualizar `PROMPT` do agente com as diretrizes de comunicação proporcional à incerteza:
  - Sempre checar eventos ativos das linhas recomendadas.
  - Se houver evento homologado pelo CCO (`homologado=True`), citar o `texto_final` e destacar opções alternativas sem evento.
  - Se for apenas candidato não homologado, usar linguagem cuidadosa (*"possível atraso/intervalo maior"*).

---

## 3. Arquivos Afetados

| Ação | Arquivo |
| :---: | :--- |
| `[MODIFY]` | `builders-day/backend/previsao/rotas.py` |
| `[MODIFY]` | `builders-day/backend/agente/agente.py` |
| `[MODIFY]` | `builders-day/backend/api.py` (injetar serviço de triagem no `Agente`) |

---

## 4. Critérios de Pronto (Verificação)

1. Ao homologar um evento (ex: buraco ou desvio na linha `557`) via Incremento 01 e perguntar no chat por uma rota que passe pela `557`, o agente chama `consultar_eventos_ativos` / recebe o evento na rota e alerta o passageiro sobre a ocorrência, sugerindo alternativa se disponível.
2. `Planejador.planeja(..., linhas_evitadas={"557"})` exclui a linha `557` já na geração de candidatos, devolvendo rotas alternativas viáveis.
3. Nenhuma regressão no endpoint `POST /api/chat` e `GET /api/rotas`.
