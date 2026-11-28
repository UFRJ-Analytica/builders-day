/* Contexto vindo da URL.
   A plataforma (porta 5180) abre esta simulação com o contrato e o nome no
   link — é assim que as duas apps se ligam, já que origens diferentes não
   compartilham canal nem armazenamento. Tudo tem padrão, então a simulação
   também abre sozinha. */

export type View = "cliente" | "business" | "ambos";

export type Modo = "roteiro" | "ia";

export interface AppContext {
  view: View;
  contrato: string;
  nome: string;
  /** "ia" usa o agente real; o roteiro continua sendo o padrão. */
  agente: Modo;
}

/** Contratos da carteira sintética; qualquer outro é recusado pelo motor local. */
export const CONTRATOS = ["DEMO-001", "DEMO-BLOQUEADO", "DEMO-INEXISTENTE"] as const;

export const DEFAULTS: AppContext = { view: "ambos", contrato: "DEMO-001", nome: "Passageiro", agente: "roteiro" };
/** Contrato da carteira fictícia fornecida usado pelo agente de IA quando a URL não traz um. */
export const CONTRATO_IA = "4154074073";
/** Contratos da carteira fictícia fornecida (10 dígitos), validados de novo pelo backend. */
const CARTEIRA = /^\d{10}$/;

const NOME_OK = /^[\p{L} .'-]{1,24}$/u;

function pick(search: string, hash: string): URLSearchParams {
  const params = new URLSearchParams(search);
  const marker = hash.indexOf("?");
  if (marker >= 0) {
    for (const [key, value] of new URLSearchParams(hash.slice(marker + 1))) {
      if (!params.has(key)) params.set(key, value);
    }
  }
  return params;
}

/** Lê o contexto sem confiar na URL: valor inválido cai no padrão. */
export function readContext(search: string, hash: string): AppContext {
  const params = pick(search, hash);
  const view = params.get("view");
  const contrato = params.get("contrato");
  const nome = params.get("nome");
  return {
    view: view === "cliente" || view === "business" || view === "ambos" ? view : DEFAULTS.view,
    contrato: contrato && ((CONTRATOS as readonly string[]).includes(contrato) || CARTEIRA.test(contrato)) ? contrato : DEFAULTS.contrato,
    nome: nome && NOME_OK.test(nome) ? nome.trim() : DEFAULTS.nome,
    agente: params.get("agente") === "ia" ? "ia" : "roteiro",
  };
}

export function readContextFromLocation(): AppContext {
  if (typeof location === "undefined") return DEFAULTS;
  return readContext(location.search, location.hash);
}
