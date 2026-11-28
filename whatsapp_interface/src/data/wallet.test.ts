/* O cliente da API local deve recusar tudo que não seja envelope sintético válido. */
import { describe, expect, it } from "vitest";
import { fetchConditions } from "./wallet";

const envelope = (dados: unknown) => ({
  fonte: "api_negociacao",
  natureza_dados: "sintetico",
  data_referencia: "2026-10-30",
  estado: "consultado",
  dados,
});

const PLANS = {
  valor_total_atualizado: 103,
  opcoes_boleto: [{ codigo_plano: "BOL-AV-01", qtde_parcelas: "000", valor_entrada: 94.76, valor_parcela: 0, valor_total: 94.76, vencimento_entrada: "2026-11-03" }],
  opcoes_cartao: [{ codigo_plano: "CAR-AV-01", qtde_parcelas: "000", valor_entrada: 97.85, valor_parcela: 0, valor_total: 97.85 }],
};

function reply(body: unknown, init: { status?: number; json?: boolean } = {}) {
  const { status = 200, json = true } = init;
  return async () =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": json ? "application/json" : "text/html" },
    });
}

describe("fetchConditions", () => {
  it("devolve exatamente os valores do motor", async () => {
    const result = await fetchConditions("DEMO-001", reply(envelope(PLANS)));
    expect(result).toEqual({
      ok: true,
      value: { total: 103, dataReferencia: "2026-10-30", boleto: PLANS.opcoes_boleto, cartao: PLANS.opcoes_cartao },
    });
  });

  it("envia o contrato no corpo e usa a rota de opções", async () => {
    let seen: { path?: string; body?: unknown } = {};
    await fetchConditions("DEMO-001", async (path, init) => {
      seen = { path, body: JSON.parse(String(init.body)) };
      return new Response(JSON.stringify(envelope(PLANS)), { headers: { "content-type": "application/json" } });
    });
    expect(seen.path).toBe("/api/opcoes");
    expect(seen.body).toEqual({ id_contrato: "DEMO-001" });
  });

  it("rede indisponível vira NAO_CONECTADA", async () => {
    const result = await fetchConditions("DEMO-001", async () => {
      throw new TypeError("failed to fetch");
    });
    expect(result).toMatchObject({ ok: false, code: "NAO_CONECTADA" });
  });

  it("resposta em HTML vira NAO_CONECTADA, não valor vazio", async () => {
    const result = await fetchConditions("DEMO-001", reply("<html></html>", { json: false }));
    expect(result).toMatchObject({ ok: false, code: "NAO_CONECTADA" });
  });

  it("erro da API preserva o código original", async () => {
    const result = await fetchConditions("DEMO-INEXISTENTE", reply({ erro: { codigo: "CONTRATO_NAO_ENCONTRADO", mensagem: "x" } }, { status: 404 }));
    expect(result).toMatchObject({ ok: false, code: "CONTRATO_NAO_ENCONTRADO" });
  });

  it("contrato bloqueado é um código conhecido", async () => {
    const result = await fetchConditions("DEMO-BLOQUEADO", reply({ erro: { codigo: "CONTRATO_BLOQUEADO", mensagem: "x" } }, { status: 403 }));
    expect(result).toMatchObject({ ok: false, code: "CONTRATO_BLOQUEADO" });
  });

  it("5xx sem envelope da API vira NAO_CONECTADA", async () => {
    const result = await fetchConditions("DEMO-001", reply({}, { status: 502 }));
    expect(result).toMatchObject({ ok: false, code: "NAO_CONECTADA" });
  });

  it("envelope sem proveniência sintética é recusado", async () => {
    const result = await fetchConditions("DEMO-001", reply({ fonte: "outra", natureza_dados: "real", dados: PLANS }));
    expect(result).toMatchObject({ ok: false, code: "RESPOSTA_INVALIDA" });
  });

  it("plano com campo faltando é recusado inteiro", async () => {
    const result = await fetchConditions(
      "DEMO-001",
      reply(envelope({ ...PLANS, opcoes_boleto: [{ codigo_plano: "X", qtde_parcelas: "000", valor_entrada: 1 }] })),
    );
    expect(result).toMatchObject({ ok: false, code: "RESPOSTA_INVALIDA" });
  });

  it("total não numérico é recusado", async () => {
    const result = await fetchConditions("DEMO-001", reply(envelope({ ...PLANS, valor_total_atualizado: "103" })));
    expect(result).toMatchObject({ ok: false, code: "RESPOSTA_INVALIDA" });
  });
});
