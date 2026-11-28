import { describe, expect, it, vi } from "vitest";
import { createCoreAgent, setCoreAccessCode } from "./core";
import type { Message } from "./types";

const ctx = { contrato: "4154074073", nome: "Caio" };
const msg = (text: string, id = "m1"): Message => ({ id, from: "cliente", at: 0, body: { kind: "texto", text }, delivery: "entregue", simulado: true });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const estado = (mensagens: { papel: string; texto: string }[], encerrado = false) =>
  ({ sessao_id: "s1", id_contrato: ctx.contrato, mensagens, encerrado, aguardando_cliente: !encerrado, saida: null, persistencia: "memoria_por_instancia" });

describe("agente de IA do WhatsApp", () => {
  it("inicia a sessão, envia a fala e mostra só mensagens novas da empresa, com o código de acesso", async () => {
    setCoreAccessCode("codigo");
    const calls: { path: string; body: Record<string, unknown>; token: string | null }[] = [];
    const fetcher = vi.fn(async (path: string, init: RequestInit) => {
      calls.push({ path, body: JSON.parse(String(init.body)), token: new Headers(init.headers).get("X-Workshop-Token") });
      return path.endsWith("iniciar")
        ? ok(estado([{ papel: "empresa", texto: "Falo com o Caio?" }]))
        : ok(estado([{ papel: "empresa", texto: "Falo com o Caio?" }, { papel: "cliente", texto: "Sim" }, { papel: "empresa", texto: "Total R$ 759,35." }]));
    });
    const agent = createCoreAgent(fetcher);
    agent.abrir(ctx);
    const replies = await agent.responder({ historico: [], ultima: msg("Sim"), ctx });
    expect(replies.map((r) => ("text" in r.body ? r.body.text : ""))).toEqual(["Falo com o Caio?", "Total R$ 759,35."]);
    expect(calls.map((c) => c.path)).toEqual(["/api/conversas/iniciar", "/api/conversas/mensagem"]);
    expect(calls[1].body).toEqual({ sessao_id: "s1", mensagem: "Sim", mensagem_id: "m1" });
    expect(calls.every((c) => c.token === "codigo")).toBe(true);
  });

  it("bloqueia após erro incerto, sem retry, até reiniciar", async () => {
    setCoreAccessCode("codigo");
    const fetcher = vi.fn(async () => { throw new TypeError("rede"); });
    const agent = createCoreAgent(fetcher);
    agent.abrir(ctx);
    const first = await agent.responder({ historico: [], ultima: msg("Oi"), ctx });
    expect(first.at(-1)?.body.kind).toBe("aviso");
    await agent.responder({ historico: [], ultima: msg("Oi de novo", "m2"), ctx });
    expect(fetcher).toHaveBeenCalledTimes(1);
    agent.abrir(ctx);
    await agent.responder({ historico: [], ultima: msg("Oi", "m3"), ctx });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("conversa sem código de acesso e não envia cabeçalho vazio", async () => {
    setCoreAccessCode("");
    const headers: (string | null)[] = [];
    const fetcher = vi.fn(async (path: string, init: RequestInit) => {
      headers.push(new Headers(init.headers).get("X-Workshop-Token"));
      return ok(path.endsWith("iniciar") ? estado([{ papel: "empresa", texto: "Oi" }]) : estado([{ papel: "empresa", texto: "Oi" }, { papel: "cliente", texto: "Oi" }, { papel: "empresa", texto: "Tudo bem?" }]));
    });
    const agent = createCoreAgent(fetcher);
    agent.abrir(ctx);
    const replies = await agent.responder({ historico: [], ultima: msg("Oi"), ctx });
    expect(headers).toEqual([null, null]);
    expect(replies.map((r) => r.body.kind)).toEqual(["texto", "texto"]);
  });
});
