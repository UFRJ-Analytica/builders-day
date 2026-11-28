import { describe, expect, it } from "vitest";
import { createMobilidadeAgent } from "./chat/mobilidade";
import type { Message } from "./chat/types";

const msg = (text: string): Message => ({ id: "m1", from: "cliente", at: 0, body: { kind: "texto", text }, delivery: "entregue", simulado: true });
const ctx = { contrato: "mobilidade", nome: "Passageiro" };

describe("agente de mobilidade", () => {
  it("envia a mensagem e a localização para /api/chat e mostra a resposta", async () => {
    let corpo: Record<string, unknown> = {};
    let url = "";
    const agente = createMobilidadeAgent(async (i, init) => {
      url = i; corpo = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ resposta: "Pegue a 426 às 14h05." }), { status: 200 });
    }, async () => ({ lat: -22.92, lon: -43.23 }));
    const r = await agente.responder({ historico: [], ultima: msg("Quero ir a Copacabana"), ctx });
    expect(url).toBe("/api/chat");
    expect(corpo).toMatchObject({ mensagem: "Quero ir a Copacabana", lat: -22.92, lon: -43.23 });
    expect(r.map((x) => x.body)).toEqual([{ kind: "texto", text: "Pegue a 426 às 14h05." }]);
  });

  it("avisa uma vez quando não há localização", async () => {
    const agente = createMobilidadeAgent(async () => new Response(JSON.stringify({ resposta: "ok" })), async () => null);
    const r1 = await agente.responder({ historico: [], ultima: msg("oi"), ctx });
    const r2 = await agente.responder({ historico: [], ultima: msg("oi"), ctx });
    expect(r1[0].body.kind).toBe("aviso");
    expect(r2.map((x) => x.body.kind)).toEqual(["texto"]);
  });

  it("mostra aviso quando o backend falha", async () => {
    const agente = createMobilidadeAgent(async () => new Response("erro", { status: 500 }), async () => ({ lat: 0, lon: 0 }));
    const r = await agente.responder({ historico: [], ultima: msg("oi"), ctx });
    expect(r[0].body.kind).toBe("aviso");
  });
});
