/* A URL é entrada não confiável: valor estranho cai no padrão, nunca passa adiante. */
import { describe, expect, it } from "vitest";
import { DEFAULTS, readContext } from "./context";

describe("readContext", () => {
  it("sem parâmetros usa os padrões", () => {
    expect(readContext("", "")).toEqual(DEFAULTS);
  });

  it("lê da query", () => {
    expect(readContext("?view=business&contrato=DEMO-BLOQUEADO&nome=Ana", "")).toEqual({
      view: "business",
      contrato: "DEMO-BLOQUEADO",
      nome: "Ana",
      agente: "roteiro",
    });
  });

  it("aceita modo IA e contrato de 10 dígitos da carteira fornecida", () => {
    expect(readContext("?agente=ia&contrato=4154074073", "")).toMatchObject({ agente: "ia", contrato: "4154074073" });
    expect(readContext("?agente=outro", "").agente).toBe("roteiro");
  });

  it("lê da query dentro do hash", () => {
    expect(readContext("", "#/?view=cliente&nome=Ana")).toMatchObject({ view: "cliente", nome: "Ana" });
  });

  it("a query da URL vence a do hash", () => {
    expect(readContext("?nome=Ana", "#/?nome=Bruno").nome).toBe("Ana");
  });

  it("view desconhecida cai no padrão", () => {
    expect(readContext("?view=tv", "").view).toBe(DEFAULTS.view);
  });

  it("contrato fora da carteira sintética cai no padrão", () => {
    expect(readContext("?contrato=REAL-999", "").contrato).toBe(DEFAULTS.contrato);
  });

  it("nome com marcação é recusado", () => {
    expect(readContext("?nome=<script>", "").nome).toBe(DEFAULTS.nome);
  });

  it("nome longo demais é recusado", () => {
    expect(readContext(`?nome=${"a".repeat(40)}`, "").nome).toBe(DEFAULTS.nome);
  });

  it("nome com acento e espaço é aceito e aparado", () => {
    expect(readContext("?nome=%20Jo%C3%A3o%20", "").nome).toBe("João");
  });
});
