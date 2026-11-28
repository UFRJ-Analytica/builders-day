/* Cliente da API local de negociação.
   Mesmo contrato do portal web (frontend/plataforma/src/devedor/negociacaoHttp.ts):
   sem proxy a resposta não é JSON da API, e isso vira NAO_CONECTADA. Nada é
   inventado — sem motor no ar, a conversa diz que não conseguiu consultar. */
import type { Conditions, Plan } from "../chat/types";

const TIMEOUT_MS = 8000;

export type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

export type Failure =
  | "NAO_CONECTADA"
  | "TIMEOUT"
  | "CONTRATO_NAO_ENCONTRADO"
  | "CONTRATO_BLOQUEADO"
  | "SEM_DEBITOS_VENCIDOS"
  | "ACESSO_NEGADO"
  | "ENTRADA_INVALIDA"
  | "RESPOSTA_INVALIDA";

const KNOWN: Failure[] = [
  "CONTRATO_NAO_ENCONTRADO",
  "CONTRATO_BLOQUEADO",
  "SEM_DEBITOS_VENCIDOS",
  "ACESSO_NEGADO",
  "ENTRADA_INVALIDA",
  "RESPOSTA_INVALIDA",
];

export type Result<T> = { ok: true; value: T } | { ok: false; code: Failure; message: string };

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function isPlan(value: unknown): value is Plan {
  const p = value as Record<string, unknown>;
  return (
    !!p &&
    typeof p.codigo_plano === "string" &&
    typeof p.qtde_parcelas === "string" &&
    isNum(p.valor_entrada) &&
    isNum(p.valor_parcela) &&
    isNum(p.valor_total) &&
    (p.vencimento_entrada === undefined || typeof p.vencimento_entrada === "string")
  );
}

const fail = (code: Failure, message: string): Result<never> => ({ ok: false, code, message });

async function post(path: string, body: unknown, fetcher: Fetcher): Promise<Result<Record<string, unknown>>> {
  let response: Response;
  try {
    response = await fetcher(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(TIMEOUT_MS) : undefined,
    });
  } catch (error) {
    const name = (error as Error)?.name;
    if (name === "TimeoutError" || name === "AbortError") return fail("TIMEOUT", "A consulta passou do tempo limite.");
    return fail("NAO_CONECTADA", "Não foi possível alcançar a API local de negociação.");
  }
  if (!(response.headers.get("content-type") || "").includes("application/json")) {
    return fail("NAO_CONECTADA", "A API local não retornou JSON; verifique o encaminhamento de /api/.");
  }
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return fail("RESPOSTA_INVALIDA", "Resposta da API não é JSON válido.");
  }
  const json = parsed as Record<string, unknown>;
  if (!response.ok) {
    const erro = (json?.erro ?? {}) as { codigo?: unknown; mensagem?: unknown };
    if (!json?.erro && response.status >= 500) return fail("NAO_CONECTADA", "A API local não respondeu.");
    const code = KNOWN.includes(erro.codigo as Failure) ? (erro.codigo as Failure) : "RESPOSTA_INVALIDA";
    return fail(code, typeof erro.mensagem === "string" ? erro.mensagem : "Falha na consulta.");
  }
  if (json?.fonte !== "api_negociacao" || json.natureza_dados !== "sintetico" || typeof json.dados !== "object" || json.dados === null) {
    return fail("RESPOSTA_INVALIDA", "Envelope inesperado: proveniência ou metadados inválidos.");
  }
  return { ok: true, value: json };
}

/** Condições do contrato. Exige o motor local no ar; nenhum valor é estimado aqui. */
export async function fetchConditions(contrato: string, fetcher: Fetcher = fetch): Promise<Result<Conditions>> {
  const result = await post("/api/opcoes", { id_contrato: contrato }, fetcher);
  if (!result.ok) return result;
  const dados = result.value.dados as Record<string, unknown>;
  const boleto = dados.opcoes_boleto;
  const cartao = dados.opcoes_cartao;
  if (!isNum(dados.valor_total_atualizado) || !Array.isArray(boleto) || !Array.isArray(cartao) || ![...boleto, ...cartao].every(isPlan)) {
    return fail("RESPOSTA_INVALIDA", "Opções com formato inesperado; nada foi exibido.");
  }
  const referencia = result.value.data_referencia;
  return {
    ok: true,
    value: {
      total: dados.valor_total_atualizado,
      dataReferencia: typeof referencia === "string" ? referencia : null,
      boleto: boleto as Plan[],
      cartao: cartao as Plan[],
    },
  };
}
