/* Roteiro determinístico da conversa, em linguagem de WhatsApp.
   -------------------------------------------------------------
   Máquina de estados sem IA: o estágio é derivado das marcas (`tag`) das
   mensagens do cliente, então a mesma conversa produz sempre a mesma resposta.
   Os textos nunca contêm valor monetário: números aparecem só nos cartões
   `condicoes` e `termos`, preenchidos com o que o motor local devolveu. Se o
   motor estiver fora do ar, a conversa diz isso em vez de estimar. */
import type { AgentContext, AgentInput, AgentReply, WhatsAppAgent } from "./agent";
import type { Conditions, Message, Plan, Quick } from "./types";
import { fetchConditions as defaultFetch, type Fetcher, type Result } from "../data/wallet";

export const TAG = {
  negociar: "negociar",
  semContato: "sem_contato",
  pessoa: "pessoa",
  naoReconheco: "nao_reconheco",
  outras: "outras",
  confirmar: "confirmar",
} as const;

const PLAN_TAG = /^plano:(boleto|cartao):(.+)$/;

const ABERTURA: Quick[] = [
  { tag: TAG.negociar, label: "Quero negociar" },
  { tag: TAG.naoReconheco, label: "Não reconheço" },
  { tag: TAG.semContato, label: "Não quero contato" },
];

const SAIDAS: Quick[] = [
  { tag: TAG.pessoa, label: "Falar com uma pessoa" },
  { tag: TAG.semContato, label: "Não quero contato" },
];

function planQuicks(conditions: Conditions): Quick[] {
  const entries: Quick[] = [];
  for (const [forma, plans] of [["boleto", conditions.boleto], ["cartao", conditions.cartao]] as const) {
    for (const plan of plans) {
      const count = Number(plan.qtde_parcelas);
      const comoPaga = !Number.isFinite(count) || count === 0 ? "à vista" : `${count}x`;
      entries.push({
        tag: `plano:${forma}:${plan.codigo_plano}`,
        label: `${forma === "boleto" ? "Boleto" : "Cartão"} ${comoPaga}`,
      });
    }
  }
  return [...entries, ...SAIDAS];
}

function findPlan(conditions: Conditions, forma: "boleto" | "cartao", codigo: string): Plan | null {
  const list = forma === "boleto" ? conditions.boleto : conditions.cartao;
  return list.find((plan) => plan.codigo_plano === codigo) ?? null;
}

/** Última resposta de condições presente no histórico, para não reconsultar. */
function lastConditions(historico: readonly Message[]): Conditions | null {
  for (let index = historico.length - 1; index >= 0; index -= 1) {
    const body = historico[index]?.body;
    if (body?.kind === "condicoes") return body.conditions;
  }
  return null;
}

function failureText(result: Extract<Result<Conditions>, { ok: false }>): string {
  switch (result.code) {
    case "NAO_CONECTADA":
      return "Não consegui consultar as condições agora: o motor local de negociação não está no ar. Nenhum valor é estimado por aqui, então prefiro não mostrar número nenhum.";
    case "TIMEOUT":
      return "A consulta demorou mais que o esperado e nada foi registrado. Pode tentar de novo em instantes.";
    case "CONTRATO_BLOQUEADO":
      return "Este contrato está bloqueado para negociação automática. Vou encaminhar para uma pessoa da equipe.";
    case "SEM_DEBITOS_VENCIDOS":
      return "Não encontrei débitos vencidos neste contrato. Se você acha que falta algo, posso chamar uma pessoa da equipe.";
    case "CONTRATO_NAO_ENCONTRADO":
      return "Não localizei este contrato na carteira fictícia da demonstração.";
    default:
      return "A consulta não retornou um resultado que eu possa exibir com segurança.";
  }
}

export function createScriptedAgent(fetchConditions: typeof defaultFetch = defaultFetch, fetcher?: Fetcher): WhatsAppAgent {
  const consultar = (contrato: string) => (fetcher ? fetchConditions(contrato, fetcher) : fetchConditions(contrato));

  return {
    id: "roteiro",
    rotulo: "Roteiro determinístico",

    abrir(ctx: AgentContext): AgentReply[] {
      return [
        {
          body: {
            kind: "template",
            nome: "aviso_negociacao",
            text: `Olá, ${ctx.nome}. Aqui é o atendimento da Ondaluz. Identificamos uma pendência no seu contrato e podemos apresentar condições de negociação, se você quiser.`,
            footer: "Ondaluz · canais oficiais",
          },
          quicks: ABERTURA,
        },
      ];
    },

    async responder({ historico, ultima, ctx }: AgentInput): Promise<AgentReply[]> {
      const tag = ultima.tag;

      if (tag === TAG.semContato) {
        return [
          {
            body: {
              kind: "texto",
              text: "Entendido. Não vamos mais procurar você por aqui. Se mudar de ideia, os canais oficiais continuam disponíveis quando quiser.",
            },
            quicks: [],
            optOut: true,
            delayMs: 700,
          },
          {
            body: { kind: "aviso", text: "Pedido de interrupção registrado nesta simulação. O roteiro não responde mais." },
          },
        ];
      }

      if (tag === TAG.pessoa || tag === TAG.naoReconheco) {
        const motivo = tag === TAG.pessoa ? "você pediu atendimento humano" : "você não reconhece a dívida";
        return [
          {
            body: {
              kind: "texto",
              text: `Combinado, ${ctx.nome}. Como ${motivo}, vou passar o caso para uma pessoa da equipe. Nada foi confirmado e você não precisa fazer mais nada agora.`,
            },
            quicks: [],
            delayMs: 700,
          },
          {
            body: { kind: "aviso", text: "Transferência simulada. Nenhum atendente real foi acionado." },
          },
        ];
      }

      if (tag === TAG.negociar || tag === TAG.outras) {
        const cached = tag === TAG.outras ? lastConditions(historico) : null;
        if (cached) {
          return [
            { body: { kind: "texto", text: "Claro. Estas são as formas disponíveis para este contrato:" }, delayMs: 500 },
            { body: { kind: "condicoes", conditions: cached }, quicks: planQuicks(cached), delayMs: 400 },
          ];
        }
        const result = await consultar(ctx.contrato);
        if (!result.ok) {
          return [
            { body: { kind: "texto", text: failureText(result) }, quicks: SAIDAS, delayMs: 600 },
          ];
        }
        return [
          {
            body: { kind: "texto", text: "Consultei seu contrato. Estas são as condições disponíveis agora:" },
            delayMs: 600,
          },
          {
            body: { kind: "condicoes", conditions: result.value },
            quicks: planQuicks(result.value),
            delayMs: 500,
          },
        ];
      }

      const planMatch = tag ? PLAN_TAG.exec(tag) : null;
      if (planMatch) {
        const forma = planMatch[1] as "boleto" | "cartao";
        const codigo = planMatch[2] as string;
        const conditions = lastConditions(historico);
        const plan = conditions ? findPlan(conditions, forma, codigo) : null;
        if (!conditions || !plan) {
          return [
            {
              body: { kind: "texto", text: "Perdi a referência dessa opção. Posso consultar as condições de novo?" },
              quicks: [{ tag: TAG.negociar, label: "Consultar de novo" }, ...SAIDAS],
              delayMs: 500,
            },
          ];
        }
        return [
          {
            body: { kind: "texto", text: "Boa escolha. Confira os termos antes de confirmar:" },
            delayMs: 500,
          },
          {
            body: { kind: "termos", plan, forma, dataReferencia: conditions.dataReferencia },
            quicks: [
              { tag: TAG.confirmar, label: "Confirmar" },
              { tag: TAG.outras, label: "Ver outras opções" },
              ...SAIDAS,
            ],
            delayMs: 400,
          },
        ];
      }

      if (tag === TAG.confirmar) {
        return [
          {
            body: {
              kind: "texto",
              text: "Registrado na demonstração. Em um atendimento real, você receberia o comprovante e o boleto pelos canais oficiais.",
            },
            quicks: [],
            delayMs: 700,
          },
          {
            body: {
              kind: "aviso",
              text: "Aceite simulado: nenhum acordo de produção foi criado, nenhum pagamento foi processado e nenhuma mensagem saiu desta máquina.",
            },
          },
        ];
      }

      /* Texto livre: o roteiro não interpreta linguagem natural e diz isso. */
      const conditions = lastConditions(historico);
      return [
        {
          body: {
            kind: "texto",
            text: "Ainda não sei interpretar mensagem escrita — esta parte é um roteiro fixo, e o agente de verdade entra depois. Pelos botões eu consigo seguir com você.",
          },
          quicks: conditions ? planQuicks(conditions) : ABERTURA,
          delayMs: 600,
        },
      ];
    },
  };
}

export const scriptedAgent = createScriptedAgent();
