/* Contratos do roteiro: determinismo, ausência de valor inventado e parada no opt-out. */
import { describe, expect, it } from "vitest";
import { createScriptedAgent, TAG } from "./scripted";
import { pendingAgent, agentFromEnv, type AgentContext } from "./agent";
import type { Conditions, Message } from "./types";
import type { Result } from "../data/wallet";

const CTX: AgentContext = { contrato: "DEMO-001", nome: "Maria" };

const CONDITIONS: Conditions = {
  total: 103,
  dataReferencia: "2026-10-30",
  boleto: [{ codigo_plano: "BOL-AV-01", qtde_parcelas: "000", valor_entrada: 94.76, valor_parcela: 0, valor_total: 94.76, vencimento_entrada: "2026-11-03" }],
  cartao: [{ codigo_plano: "CAR-AV-01", qtde_parcelas: "000", valor_entrada: 97.85, valor_parcela: 0, valor_total: 97.85 }],
};

const ok = async (): Promise<Result<Conditions>> => ({ ok: true, value: CONDITIONS });
const offline = async (): Promise<Result<Conditions>> => ({ ok: false, code: "NAO_CONECTADA", message: "fora do ar" });

function msg(text: string, tag?: string, from: Message["from"] = "cliente"): Message {
  return { id: `m-${tag ?? text}`, from, at: 1, body: { kind: "texto", text }, delivery: "lido", simulado: true, tag };
}

function conditionsMsg(): Message {
  return { id: "m-cond", from: "empresa", at: 2, body: { kind: "condicoes", conditions: CONDITIONS }, delivery: "lido", simulado: true };
}

const agent = createScriptedAgent(ok);
const textOf = (replies: { body: { kind: string } }[]) =>
  replies.map((reply) => ("text" in reply.body ? (reply.body as { text: string }).text : "")).join(" ");

describe("abertura", () => {
  it("abre com template aprovado e oferece saída imediata", () => {
    const replies = agent.abrir(CTX);
    expect(replies).toHaveLength(1);
    expect(replies[0]?.body.kind).toBe("template");
    expect(replies[0]?.quicks?.map((q) => q.tag)).toContain(TAG.semContato);
  });

  it("usa o nome do contexto e não cita valor", () => {
    const replies = agent.abrir({ contrato: "DEMO-001", nome: "João" });
    const text = textOf(replies);
    expect(text).toContain("João");
    expect(text).not.toMatch(/R\$|\d+,\d{2}/);
  });
});

describe("consulta de condições", () => {
  it("mostra as condições vindas do motor, sem alterar valor", async () => {
    const replies = await agent.responder({ historico: [], ultima: msg("Quero negociar", TAG.negociar), ctx: CTX });
    const card = replies.find((reply) => reply.body.kind === "condicoes");
    expect(card?.body).toEqual({ kind: "condicoes", conditions: CONDITIONS });
    expect(textOf(replies)).not.toMatch(/R\$/);
  });

  it("oferece um botão por plano devolvido", async () => {
    const replies = await agent.responder({ historico: [], ultima: msg("Quero negociar", TAG.negociar), ctx: CTX });
    const tags = replies.at(-1)?.quicks?.map((quick) => quick.tag) ?? [];
    expect(tags).toContain("plano:boleto:BOL-AV-01");
    expect(tags).toContain("plano:cartao:CAR-AV-01");
  });

  it("motor fora do ar: diz que não consultou e não exibe número", async () => {
    const replies = await createScriptedAgent(offline).responder({ historico: [], ultima: msg("Quero negociar", TAG.negociar), ctx: CTX });
    expect(replies.some((reply) => reply.body.kind === "condicoes")).toBe(false);
    expect(textOf(replies)).toContain("não está no ar");
    expect(textOf(replies)).not.toMatch(/R\$|\d+,\d{2}/);
  });

  it("reaproveita as condições do histórico em vez de reconsultar", async () => {
    let calls = 0;
    const counting = createScriptedAgent(async () => {
      calls += 1;
      return { ok: true, value: CONDITIONS };
    });
    await counting.responder({ historico: [conditionsMsg()], ultima: msg("Ver outras opções", TAG.outras), ctx: CTX });
    expect(calls).toBe(0);
  });
});

describe("escolha de plano", () => {
  it("mostra os termos do plano escolhido", async () => {
    const replies = await agent.responder({
      historico: [conditionsMsg()],
      ultima: msg("Boleto à vista", "plano:boleto:BOL-AV-01"),
      ctx: CTX,
    });
    const termos = replies.find((reply) => reply.body.kind === "termos");
    expect(termos?.body).toMatchObject({ kind: "termos", forma: "boleto", plan: { codigo_plano: "BOL-AV-01" } });
  });

  it("exige confirmação explícita antes de registrar", async () => {
    const replies = await agent.responder({
      historico: [conditionsMsg()],
      ultima: msg("Boleto à vista", "plano:boleto:BOL-AV-01"),
      ctx: CTX,
    });
    expect(replies.at(-1)?.quicks?.map((quick) => quick.tag)).toContain(TAG.confirmar);
  });

  it("plano sem referência no histórico não inventa termos", async () => {
    const replies = await agent.responder({ historico: [], ultima: msg("x", "plano:boleto:BOL-AV-01"), ctx: CTX });
    expect(replies.some((reply) => reply.body.kind === "termos")).toBe(false);
    expect(textOf(replies)).toContain("Perdi a referência");
  });

  it("código de plano inexistente é recusado", async () => {
    const replies = await agent.responder({ historico: [conditionsMsg()], ultima: msg("x", "plano:boleto:NAO-EXISTE"), ctx: CTX });
    expect(replies.some((reply) => reply.body.kind === "termos")).toBe(false);
  });
});

describe("confirmação", () => {
  it("marca o aceite como simulado", async () => {
    const replies = await agent.responder({ historico: [conditionsMsg()], ultima: msg("Confirmar", TAG.confirmar), ctx: CTX });
    const aviso = replies.find((reply) => reply.body.kind === "aviso");
    expect("text" in (aviso?.body ?? {}) && (aviso?.body as { text: string }).text).toContain("nenhum acordo de produção");
  });
});

describe("saídas", () => {
  it("opt-out encerra o fio e limpa os botões", async () => {
    const replies = await agent.responder({ historico: [], ultima: msg("Não quero contato", TAG.semContato), ctx: CTX });
    expect(replies[0]?.optOut).toBe(true);
    expect(replies[0]?.quicks).toEqual([]);
  });

  it("pedido de atendimento humano transfere sem confirmar nada", async () => {
    const replies = await agent.responder({ historico: [], ultima: msg("Falar com uma pessoa", TAG.pessoa), ctx: CTX });
    expect(textOf(replies)).toContain("pessoa da equipe");
    expect(textOf(replies)).toContain("Nada foi confirmado");
  });

  it("não reconhecer a dívida também transfere", async () => {
    const replies = await agent.responder({ historico: [], ultima: msg("Não reconheço", TAG.naoReconheco), ctx: CTX });
    expect(textOf(replies)).toContain("não reconhece a dívida");
  });
});

describe("texto livre", () => {
  it("admite que não interpreta escrita em vez de fingir", async () => {
    const replies = await agent.responder({ historico: [], ultima: msg("quero pagar em 3 vezes"), ctx: CTX });
    expect(textOf(replies)).toContain("não sei interpretar");
    expect(replies[0]?.quicks?.length).toBeGreaterThan(0);
  });

  it("não cita valor mesmo com condições no histórico", async () => {
    const replies = await agent.responder({ historico: [conditionsMsg()], ultima: msg("quanto fica?"), ctx: CTX });
    expect(textOf(replies)).not.toMatch(/R\$|\d+,\d{2}/);
  });
});

describe("determinismo", () => {
  it("a mesma entrada produz a mesma saída", async () => {
    const input = { historico: [conditionsMsg()], ultima: msg("Confirmar", TAG.confirmar), ctx: CTX };
    const first = await agent.responder(input);
    const second = await agent.responder(input);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});

describe("seleção por ambiente", () => {
  it("padrão e 'roteiro' usam a máquina de estados", () => {
    expect(agentFromEnv(agent, undefined).id).toBe("roteiro");
    expect(agentFromEnv(agent, "roteiro").id).toBe("roteiro");
  });

  it("qualquer outro valor recusa em vez de fingir um modelo", async () => {
    const selected = agentFromEnv(agent, "modelo");
    expect(selected).toBe(pendingAgent);
    const replies = await selected.responder({ historico: [], ultima: msg("oi"), ctx: CTX });
    expect(textOf(replies)).toContain("Sem agente conectado");
  });
});
