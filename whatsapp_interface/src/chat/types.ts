/* Modelo da conversa encenada.
   Toda mensagem nasce com `simulado: true`: nada aqui atravessa a Cloud API.
   Valores monetários só aparecem dentro de `condicoes`, preenchidos com o que
   o motor local devolveu — o roteiro não calcula nem arredonda número algum. */

export type Party = "cliente" | "empresa";

/** Estados de entrega que o WhatsApp mostra; aqui são encenados. */
export type Delivery = "enviado" | "entregue" | "lido";

export interface Quick {
  tag: string;
  label: string;
}

export interface Plan {
  codigo_plano: string;
  qtde_parcelas: string;
  valor_entrada: number;
  valor_parcela: number;
  valor_total: number;
  vencimento_entrada?: string;
}

export interface Conditions {
  total: number;
  dataReferencia: string | null;
  boleto: Plan[];
  cartao: Plan[];
}

export type Body =
  /** Bolha comum. */
  | { kind: "texto"; text: string }
  /** Mensagem de template aprovado: a única forma de iniciar conversa fora da janela de 24h. */
  | { kind: "template"; nome: string; text: string; footer?: string }
  /** Cartão de condições preenchido com dados do motor local. */
  | { kind: "condicoes"; conditions: Conditions }
  /** Termos de um plano escolhido, antes da confirmação. */
  | { kind: "termos"; plan: Plan; forma: "boleto" | "cartao"; dataReferencia: string | null }
  /** Aviso de sistema, centralizado, fora do fio da conversa. */
  | { kind: "aviso"; text: string };

export interface Message {
  id: string;
  from: Party;
  at: number;
  body: Body;
  delivery: Delivery;
  /** Marcador da resposta rápida que originou a mensagem; o roteiro deriva o estágio disto. */
  tag?: string;
  /** Id da mensagem que esta responde. Deduplica resposta quando há duas abas com o motor. */
  replyTo?: string;
  simulado: true;
}

export interface AssistantDraft {
  status: "loading" | "ready" | "error";
  draft: string;
  /** Exact message ids this draft was generated for; stale drafts cannot be sent. */
  source: string;
  cacheHit?: boolean;
  error?: string;
}

export interface Conversation {
  /** Private operator state, never rendered in the client message list. */
  assistant?: AssistantDraft;
  messages: Message[];
  /** Respostas rápidas oferecidas agora; vazio quando a vez é de texto livre. */
  quicks: Quick[];
  /** A empresa está "digitando…". */
  typing: boolean;
  /** O cliente pediu para não ser contatado: o roteiro para de responder. */
  optOut: boolean;
}

export const EMPTY: Conversation = { messages: [], quicks: [], typing: false, optOut: false };

export function brl(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function hhmm(at: number): string {
  return new Date(at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** Parcelas vêm como "000" (à vista) ou "012" na carteira sintética. */
export function parcelLabel(plan: Plan): string {
  const count = Number(plan.qtde_parcelas);
  if (!Number.isFinite(count) || count === 0) return "à vista";
  return `${count}x`;
}
