/* Duas abas não podem duplicar a conversa nem perder mensagem. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { dedupe, load, merge, type Snapshot } from "./channel";
import { EMPTY, type Message } from "./types";

function msg(id: string, at: number, extra: Partial<Message> = {}): Message {
  return { id, from: "empresa", at, body: { kind: "texto", text: `t-${id}` }, delivery: "lido", simulado: true, ...extra };
}

const snapshot = (rev: number, messages: Message[]): Snapshot => ({ rev, conversation: { ...EMPTY, messages } });
afterEach(() => vi.unstubAllGlobals());

it("descarta rascunho inválido ao recuperar cache sem perder o histórico", () => {
  const stored = { ...snapshot(2, [msg("a", 1)]), conversation: { ...EMPTY, messages: [msg("a", 1)], assistant: { status: "ready", draft: 10, source: "a" } } };
  vi.stubGlobal("localStorage", { getItem: () => JSON.stringify(stored) });
  expect(load("roteiro:4154074073")?.conversation.assistant).toBeUndefined();
  expect(load("roteiro:4154074073")?.conversation.messages).toHaveLength(1);
});

describe("dedupe", () => {
  it("mantém mensagens distintas em ordem de tempo", () => {
    expect(dedupe([msg("b", 2), msg("a", 1)]).map((m) => m.id)).toEqual(["a", "b"]);
  });

  it("colapsa duas respostas iguais ao mesmo gatilho", () => {
    const body = { kind: "texto", text: "mesma resposta" } as const;
    const kept = dedupe([
      msg("x", 1, { replyTo: "gatilho", body }),
      msg("y", 2, { replyTo: "gatilho", body }),
    ]);
    expect(kept).toHaveLength(1);
  });

  it("mantém respostas diferentes ao mesmo gatilho", () => {
    const kept = dedupe([
      msg("x", 1, { replyTo: "g", body: { kind: "texto", text: "primeira" } }),
      msg("y", 2, { replyTo: "g", body: { kind: "texto", text: "segunda" } }),
    ]);
    expect(kept).toHaveLength(2);
  });

  it("remove id repetido", () => {
    expect(dedupe([msg("a", 1), msg("a", 1)])).toHaveLength(1);
  });

  it("não colapsa mensagens do cliente, que não têm replyTo", () => {
    const body = { kind: "texto", text: "oi" } as const;
    expect(dedupe([msg("a", 1, { from: "cliente", body }), msg("b", 2, { from: "cliente", body })])).toHaveLength(2);
  });
});

describe("merge", () => {
  it("revisão maior vence", () => {
    const result = merge(snapshot(1, [msg("a", 1)]), snapshot(2, [msg("b", 2)]));
    expect(result.rev).toBe(2);
  });

  it("revisão menor é ignorada", () => {
    const local = snapshot(5, [msg("a", 1)]);
    expect(merge(local, snapshot(2, [msg("b", 2)]))).toBe(local);
  });

  it("empate de revisão: vence quem tem mais mensagens", () => {
    const result = merge(snapshot(3, [msg("a", 1)]), snapshot(3, [msg("a", 1), msg("b", 2)]));
    expect(result.conversation.messages).toHaveLength(2);
  });

  it("empate sem ganho mantém o estado local", () => {
    const local = snapshot(3, [msg("a", 1)]);
    expect(merge(local, snapshot(3, [msg("b", 2)]))).toBe(local);
  });
});
