/* Sincronização das duas telas.
   -----------------------------
   `BroadcastChannel` é por ORIGEM: funciona entre as abas desta simulação
   (porta 5190), e deliberadamente não alcança a plataforma na 5180 — origens
   diferentes não compartilham canal nem armazenamento. A ligação com a
   plataforma é por link com contexto na URL, não por estado compartilhado.

   `localStorage` guarda a conversa para sobreviver a recarga. Ambos degradam
   em silêncio quando o navegador bloqueia: a simulação segue local à aba. */
import type { Conversation, Message } from "./types";

const NAME = "desenrola-zap-v1";
const STORE_KEY = "desenrola-zap-conversa-v1";

export interface Snapshot {
  rev: number;
  conversation: Conversation;
}

/** Remove respostas duplicadas quando duas abas rodaram o roteiro para a mesma mensagem. */
export function dedupe(messages: readonly Message[]): Message[] {
  const seenReply = new Set<string>();
  const seenId = new Set<string>();
  const kept: Message[] = [];
  for (const message of messages) {
    if (seenId.has(message.id)) continue;
    if (message.replyTo !== undefined) {
      const key = `${message.replyTo}|${message.body.kind}|${"text" in message.body ? message.body.text : ""}`;
      if (seenReply.has(key)) continue;
      seenReply.add(key);
    }
    seenId.add(message.id);
    kept.push(message);
  }
  return kept.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/** Escolhe entre o estado local e o recebido: vence a revisão maior. */
export function merge(local: Snapshot, incoming: Snapshot): Snapshot {
  if (incoming.rev > local.rev) {
    return { rev: incoming.rev, conversation: { ...incoming.conversation, messages: dedupe(incoming.conversation.messages) } };
  }
  if (incoming.rev === local.rev && incoming.conversation.messages.length > local.conversation.messages.length) {
    return { rev: incoming.rev, conversation: { ...incoming.conversation, messages: dedupe(incoming.conversation.messages) } };
  }
  return local;
}

export function load(scope = ""): Snapshot | null {
  try {
    const raw = localStorage.getItem(`${STORE_KEY}:${scope}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Snapshot;
    if (typeof parsed?.rev !== "number" || !Array.isArray(parsed?.conversation?.messages)) return null;
    const candidate = parsed.conversation.assistant;
    const assistant = candidate && ["loading", "ready", "error"].includes(candidate.status)
      && typeof candidate.draft === "string" && typeof candidate.source === "string"
      && (candidate.error === undefined || typeof candidate.error === "string")
      && (candidate.cacheHit === undefined || typeof candidate.cacheHit === "boolean") ? candidate : undefined;
    return { rev: parsed.rev, conversation: { ...parsed.conversation, typing: false,
      assistant: assistant?.status === "loading" ? { ...assistant, status: "error", error: "Geração interrompida. Gere novamente; nada foi enviado." } : assistant,
      messages: dedupe(parsed.conversation.messages) } };
  } catch {
    return null;
  }
}

export function save(snapshot: Snapshot, scope = ""): void {
  try {
    localStorage.setItem(`${STORE_KEY}:${scope}`, JSON.stringify(snapshot));
  } catch {
    /* sem armazenamento: a conversa vive só nesta aba */
  }
}

export function clear(scope = ""): void {
  try {
    localStorage.removeItem(`${STORE_KEY}:${scope}`);
  } catch {
    /* nada a limpar */
  }
}

export interface Channel {
  post(snapshot: Snapshot): void;
  close(): void;
}

export function open(onMessage: (snapshot: Snapshot) => void, scope = ""): Channel {
  if (typeof BroadcastChannel === "undefined") return { post: () => {}, close: () => {} };
  const channel = new BroadcastChannel(`${NAME}:${scope}`);
  channel.onmessage = (event: MessageEvent<Snapshot>) => {
    const data = event.data;
    if (typeof data?.rev === "number" && Array.isArray(data?.conversation?.messages)) onMessage(data);
  };
  return {
    post: (snapshot) => channel.postMessage(snapshot),
    close: () => channel.close(),
  };
}
