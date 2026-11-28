/* Peças da tela de conversa: cabeçalho, lista, respostas rápidas e barra de
   digitação. Tudo dimensionado para toque: alvos de 44px e barra fixa com
   área segura, como em aplicativo. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DesenrolaAvatar } from "../brand/DesenrolaMark";
import { Bubble } from "./Bubble";
import type { Conversation, Party, Quick } from "../chat/types";

export function ChatHeader({ title, sub, typing, avatar }: { title: string; sub: string; typing: boolean; avatar: "marca" | "pessoa" }) {
  return (
    <header className="wa-head">
      <span className="wa-back" aria-hidden="true">
        ‹
      </span>
      {avatar === "marca" ? <DesenrolaAvatar size={38} /> : <span className="wa-avatar wa-avatar-person" aria-hidden="true">M</span>}
      <span className="wa-head-text">
        <b>{title}</b>
        <small aria-live="polite">{typing ? "digitando…" : sub}</small>
      </span>
      <span className="wa-head-icons" aria-hidden="true">
        <i>⌕</i>
        <i>⋮</i>
      </span>
    </header>
  );
}

export function MessageList({ conversation, perspective }: { conversation: Conversation; perspective: Party }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [conversation.messages.length, conversation.typing]);

  return (
    <div className="wa-list" role="log" aria-label="Mensagens da conversa simulada">
      <p className="wa-encrypt">
        Simulação, sem envio real pelo WhatsApp. A IA recebe o histórico pelo backend.
      </p>
      <ul className="wa-msgs">
        {conversation.messages.map((message) => (
          <Bubble key={message.id} message={message} perspective={perspective} />
        ))}
        {conversation.typing && perspective === "cliente" ? (
          <li className="wa-row is-in">
            <div className="wa-bubble wa-typing" aria-label="digitando">
              <span />
              <span />
              <span />
            </div>
          </li>
        ) : null}
      </ul>
      <div ref={end} />
    </div>
  );
}

export function QuickReplies({ quicks, onPick }: { quicks: Quick[]; onPick: (quick: Quick) => void }) {
  if (quicks.length === 0) return null;
  return (
    <div className="wa-quicks" role="group" aria-label="Respostas rápidas">
      {quicks.map((quick) => (
        <button key={quick.tag} type="button" className="wa-quick" onClick={() => onPick(quick)}>
          {quick.label}
        </button>
      ))}
    </div>
  );
}

/** Teclado físico ou de toque: muda o que a tecla Enter faz. */
function useCoarsePointer(): boolean {
  const query = "(hover: none) and (pointer: coarse)";
  const [coarse, setCoarse] = useState(() => (typeof matchMedia === "undefined" ? false : matchMedia(query).matches));
  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const media = matchMedia(query);
    const update = () => setCoarse(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return coarse;
}

/* O teclado virtual cobre a barra sem avisar o layout. visualViewport é a
   única medida confiável do quanto ele ocupa; publicamos como variável CSS
   para a barra subir junto. */
function useKeyboardInset(): void {
  useEffect(() => {
    const viewport = typeof window !== "undefined" ? window.visualViewport : undefined;
    if (!viewport) return;
    const apply = () => {
      const hidden = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      document.documentElement.style.setProperty("--wa-kb", `${Math.round(hidden)}px`);
    };
    apply();
    viewport.addEventListener("resize", apply);
    viewport.addEventListener("scroll", apply);
    return () => {
      viewport.removeEventListener("resize", apply);
      viewport.removeEventListener("scroll", apply);
      document.documentElement.style.removeProperty("--wa-kb");
    };
  }, []);
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.2 15 12 3.4 13.8Z" fill="currentColor" />
    </svg>
  );
}

const MAX_LINHAS = 5;

export function Composer({
  onSend,
  placeholder,
  disabled,
  busy,
}: {
  onSend: (text: string) => void;
  placeholder: string;
  /** Conversa encerrada: bloqueia campo e botão. */
  disabled?: boolean;
  /** Resposta em andamento: bloqueia só o envio; digitar continua liberado. */
  busy?: boolean;
}) {
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const coarse = useCoarsePointer();
  useKeyboardInset();

  /* Cresce com o conteúdo; o teto de linhas vem do max-height no CSS, que
     então liga a rolagem interna. */
  const resize = () => {
    const node = field.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
  };
  useEffect(resize, [text]);

  const vazio = !text.trim();
  const podeEnviar = !vazio && !disabled && !busy;

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!podeEnviar) return;
    onSend(text);
    setText("");
    const node = field.current;
    if (node) {
      node.style.height = "auto";
      node.focus();   /* o foco não se perde entre mensagens */
    }
  };

  return (
    <form className="wa-composer" onSubmit={submit}>
      <label className="wa-input">
        <span className="sr-only">Mensagem</span>
        <textarea
          ref={field}
          rows={1}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            /* Desktop: Enter envia, Shift+Enter quebra linha. Toque: Enter
               sempre quebra linha, e o envio é só pelo botão. */
            if (event.key !== "Enter" || coarse || event.shiftKey) return;
            if (event.nativeEvent.isComposing) return;   /* acento em composição */
            event.preventDefault();
            submit();
          }}
          placeholder={disabled ? "Contato interrompido a pedido do cliente" : placeholder}
          disabled={disabled}
          enterKeyHint={coarse ? "enter" : "send"}
          autoComplete="off"
          style={{ ["--wa-linhas" as string]: MAX_LINHAS }}
        />
      </label>
      <button
        type="submit"
        className="wa-send"
        disabled={!podeEnviar}
        aria-label={busy ? "Aguardando resposta" : "Enviar"}
      >
        <SendIcon />
      </button>
    </form>
  );
}
