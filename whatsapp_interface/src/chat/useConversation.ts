/* Um estado para as duas telas. No roteiro assistido, apenas o endpoint
   read-only do copiloto gera rascunhos: o grafo autônomo nunca é chamado.
   Recuperação local não repete chamadas nem aprova mensagens. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentContext, WhatsAppAgent } from "./agent";
import * as channel from "./channel";
import { EMPTY, type Body, type Conversation, type Delivery, type Message, type Party } from "./types";

let counter = 0;

function newId(): string {
  counter += 1;
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${counter.toString(36)}-${random}`;
}

function message(from: Party, body: Body, extra: Partial<Message> = {}): Message {
  return { id: newId(), from, at: Date.now(), body, delivery: "lido", simulado: true, ...extra };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface ConversationApi {
  conversation: Conversation;
  /** Envia como cliente e solicita rascunho privado (ou resposta no modo autônomo). */
  enviarCliente(text: string, tag?: string): void;
  /** Envia como operador na tela do WhatsApp Business; não dispara o roteiro. */
  enviarEmpresa(text: string): void;
  /** Injeta mensagens proativas vindas do Motor de Vigília / CCO (Fluxos 2 e 3). */
  receberProativa(replies: { body: Body; quicks?: import("./types").Quick[] }[]): void;
  reiniciar(): void;
  limpar(): void;
  gerarSugestao(): void;
  editarSugestao(text: string): void;
  aprovarSugestao(): void;
  descartarSugestao(): void;
}

export function useConversation(agent: WhatsAppAgent, ctx: AgentContext, options: { humanApproval?: boolean; scope?: string } = {}): ConversationApi {
  const human = options.humanApproval === true;
  const scope = options.scope ?? `${agent.id}:${ctx.contrato}`;
  const [snapshot, setSnapshot] = useState<channel.Snapshot>(() => ({ rev: 0, conversation: EMPTY }));
  const ref = useRef(snapshot);
  const link = useRef<channel.Channel | null>(null);
  const started = useRef(false);
  const running = useRef(false);
  const generation = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current += 1; }; }, []);

  const commit = useCallback((next: Conversation) => {
    const merged: channel.Snapshot = { rev: ref.current.rev + 1, conversation: { ...next, messages: channel.dedupe(next.messages) } };
    ref.current = merged;
    setSnapshot(merged);
    channel.save(merged, scope);
    link.current?.post(merged);
  }, [scope]);

  const patch = useCallback((change: (current: Conversation) => Conversation) => {
    commit(change(ref.current.conversation));
  }, [commit]);

  /* Abertura: só na primeira montagem sem histórico guardado. */
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const stored = channel.load(scope);
    if (human && stored) {
      ref.current = stored;
      setSnapshot(stored);
      return;
    }
    const replies = human ? [] : agent.abrir(ctx);
    const messages = replies.map((reply) => message("empresa", reply.body));
    const last = replies[replies.length - 1];
    commit({ ...EMPTY, messages, quicks: last?.quicks ?? [] });
  }, [agent, ctx, commit, human, scope]);

  /* Canal entre abas da mesma origem. */
  useEffect(() => {
    const link_ = channel.open((incoming) => {
      const merged = channel.merge(ref.current, incoming);
      if (merged !== ref.current) {
        ref.current = merged;
        setSnapshot(merged);
      }
    }, scope);
    link.current = link_;
    return () => {
      link_.close();
      link.current = null;
    };
  }, [scope]);

  const sourceOf = (current: Conversation) => current.messages.map(m => m.id).join("|");
  const gerarSugestao = useCallback(async () => {
    if (!human || ref.current.conversation.optOut || ref.current.conversation.assistant?.status === "loading") return;
    const source = sourceOf(ref.current.conversation);
    const request = ++generation.current;
    const mensagens = ref.current.conversation.messages.flatMap(m =>
      (m.body.kind === "texto" || m.body.kind === "template") ? [{ papel: m.from, texto: m.body.text }] : []);
    patch(current => ({ ...current, assistant: { status: "loading", draft: "", source } }));
    const valid = () => mounted.current && request === generation.current && sourceOf(ref.current.conversation) === source;
    try {
      const response = await fetch("/api/copiloto/sugerir", {
        method: "POST", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ id_contrato: ctx.contrato, mensagens }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = await response.json();
      if (result.agente !== "negociador_assistente" || typeof result.sugestao !== "string" || !result.sugestao.trim() ||
          typeof result.cache?.hit !== "boolean" || typeof result.cache?.chave !== "string") throw new Error("Resposta inválida");
      if (valid()) patch(current => ({ ...current, assistant: { status: "ready", draft: result.sugestao, source, cacheHit: result.cache.hit } }));
    } catch {
      if (valid()) patch(current => ({ ...current, assistant: { status: "error", draft: "", source,
        error: "Não foi possível gerar a sugestão. Tente novamente; nada foi enviado." } }));
    }
  }, [human, ctx.contrato, patch]);

  const editarSugestao = useCallback((text: string) => {
    patch(current => current.assistant?.status === "ready" ? { ...current, assistant: { ...current.assistant, draft: text } } : current);
  }, [patch]);
  const descartarSugestao = useCallback(() => {
    generation.current += 1;
    patch(current => ({ ...current, assistant: undefined }));
  }, [patch]);
  const aprovarSugestao = useCallback(() => {
    // Reconcile shared state to reject approval from a stale tab.
    const stored = channel.load(scope);
    if (stored) ref.current = channel.merge(ref.current, stored);
    const current = ref.current.conversation;
    const draft = current.assistant;
    if (!human || current.optOut || draft?.status !== "ready" || !draft.draft.trim() || draft.source !== sourceOf(current)) return;
    generation.current += 1;
    commit({ ...current, assistant: undefined, messages: [...current.messages, message("empresa", { kind: "texto", text: draft.draft.trim() })] });
  }, [human, scope, commit]);

  const run = useCallback(async (trigger: Message) => {
    if (running.current) return;
    running.current = true;
    // Include backend latency, not only the simulated response animation.
    patch(current => ({ ...current, typing: true, quicks: [] }));
    try {
      const replies = await agent.responder({ historico: ref.current.conversation.messages, ultima: trigger, ctx });
      for (const reply of replies) {
        patch((current) => ({ ...current, typing: true, quicks: [] }));
        await sleep(reply.delayMs ?? 450);
        patch((current) => {
          /* Outra aba já respondeu a este gatilho: não duplica. */
          const already = current.messages.some(
            (m) => m.replyTo === trigger.id && m.body.kind === reply.body.kind && ("text" in m.body ? m.body.text : "") === ("text" in reply.body ? reply.body.text : ""),
          );
          if (already) return { ...current, typing: false };
          return {
            ...current,
            typing: false,
            quicks: reply.quicks ?? current.quicks,
            optOut: reply.optOut ? true : current.optOut,
            messages: [...current.messages, message("empresa", reply.body, { replyTo: trigger.id })],
          };
        });
      }
    } finally {
      running.current = false;
      patch((current) => ({ ...current, typing: false }));
    }
  }, [agent, ctx, patch]);

  const enviarCliente = useCallback((text: string, tag?: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const outgoing = message("cliente", { kind: "texto", text: trimmed }, { tag, delivery: "entregue" as Delivery });
    patch((current) => ({ ...current, quicks: [], messages: [...current.messages, outgoing] }));
    if (human) {
      generation.current += 1;
      patch(current => ({ ...current, assistant: undefined }));
      void gerarSugestao();
    } else if (!ref.current.conversation.optOut) void run(outgoing);
  }, [patch, run, human, gerarSugestao]);

  const enviarEmpresa = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed || ref.current.conversation.optOut) return;
    generation.current += 1;
    patch((current) => ({ ...current, assistant: undefined, messages: [...current.messages, message("empresa", { kind: "texto", text: trimmed })] }));
  }, [patch]);

  const receberProativa = useCallback((replies: { body: Body; quicks?: import("./types").Quick[] }[]) => {
    if (!replies.length || ref.current.conversation.optOut) return;
    patch((current) => {
      const novas = replies.map((r) => message("empresa", r.body));
      const last = replies[replies.length - 1];
      return {
        ...current,
        quicks: last?.quicks ?? current.quicks,
        messages: [...current.messages, ...novas],
      };
    });
  }, [patch]);

  const reiniciar = useCallback(() => {
    if (!human && running.current) return;
    generation.current += 1;
    const replies = human ? [] : agent.abrir(ctx);
    const messages = replies.map((reply) => message("empresa", reply.body));
    commit({ ...EMPTY, messages, quicks: replies[replies.length - 1]?.quicks ?? [] });
  }, [agent, ctx, commit, human, scope]);

  const limpar = useCallback(() => {
    if (!human && running.current) return;
    generation.current += 1;
    channel.clear(scope);
    commit(EMPTY);
  }, [commit, scope, human]);

  return useMemo(
    () => ({ conversation: snapshot.conversation, enviarCliente, enviarEmpresa, receberProativa, reiniciar, limpar, gerarSugestao, editarSugestao, aprovarSugestao, descartarSugestao }),
    [snapshot.conversation, enviarCliente, enviarEmpresa, receberProativa, reiniciar, limpar, gerarSugestao, editarSugestao, aprovarSugestao, descartarSugestao],
  );
}
