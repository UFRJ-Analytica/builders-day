/* Raiz da simulação: as duas telas, um estado só.
   Mobile-first — no celular aparece uma tela por vez, com abas; a partir de
   1024px as duas ficam lado a lado, cada uma na sua moldura de aparelho. */
import { useEffect, useMemo, useState } from "react";
import { agentFromEnv } from "./chat/agent";
import { coreAgent } from "./chat/core";
import { scriptedAgent } from "./chat/scripted";
import { useConversation } from "./chat/useConversation";
import { CONTRATO_IA, readContextFromLocation, type AppContext, type Modo, type View } from "./context";
import type { WhatsAppAgent } from "./chat/agent";
import { BusinessScreen } from "./screens/BusinessScreen";
import { ClientScreen } from "./screens/ClientScreen";
import "./styles/app.css";

const PLATAFORMA = import.meta.env.VITE_PLATAFORMA_URL ?? "http://127.0.0.1:5180/#/devedor";

function useWide(): boolean {
  const [wide, setWide] = useState(() => (typeof matchMedia === "undefined" ? true : matchMedia("(min-width: 1024px)").matches));
  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const query = matchMedia("(min-width: 1024px)");
    const update = () => setWide(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide;
}

export function App() {
  const ctx = useMemo(() => readContextFromLocation(), []);
  const [modo, setModo] = useState<Modo>(ctx.agente);
  const scripted = useMemo(() => agentFromEnv(scriptedAgent, import.meta.env.VITE_ZAP_AGENT), []);
  const agent = modo === "ia" ? coreAgent : scripted;
  /* O agente de IA só conhece a carteira fictícia fornecida (10 dígitos). */
  const contrato = modo === "ia" && ctx.contrato.startsWith("DEMO-") ? CONTRATO_IA : ctx.contrato;
  return <Session key={`${modo}:${contrato}`} ctx={ctx} modo={modo} setModo={setModo} agent={agent} contrato={contrato} />;
}

function Session({ ctx, modo, setModo, agent, contrato }: {
  ctx: AppContext; modo: Modo; setModo: (modo: Modo) => void; agent: WhatsAppAgent; contrato: string;
}) {
  const agentCtx = useMemo(() => ({ contrato, nome: ctx.nome }), [contrato, ctx.nome]);
  const api = useConversation(agent, agentCtx, { humanApproval: modo === "roteiro", scope: `${modo}:${contrato}` });
  const wide = useWide();
  const [view, setView] = useState<View>(ctx.view);

  /* Lado a lado só cabe em tela larga; no celular cai para uma tela por vez. */
  const effective: Exclude<View, "ambos">[] =
    view === "ambos" && wide ? ["cliente", "business"] : view === "ambos" ? ["cliente"] : [view];
  const tabs: { id: View; label: string }[] = [
    { id: "cliente", label: "Cliente" },
    { id: "business", label: "Business" },
    ...(wide ? [{ id: "ambos" as View, label: "Lado a lado" }] : []),
  ];

  return (
    <div className="wa-root">
      <div className="wa-topbar">
        <p className="wa-topbar-title">
          Deal<span className="wa-suffix">X</span> <span>· simulação de WhatsApp</span>
        </p>
        <nav className="wa-tabs" aria-label="Tela">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`wa-tab${(view === tab.id || (view === "ambos" && !wide && tab.id === "cliente")) ? " is-on" : ""}`}
              aria-pressed={view === tab.id}
              onClick={() => setView(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
        <div className="wa-topbar-acts">
          <div className="wa-tabs" role="group" aria-label="Agente">
            {(["roteiro", "ia"] as Modo[]).map((m) => (
              <button key={m} type="button" className={`wa-tab${modo === m ? " is-on" : ""}`} aria-pressed={modo === m}
                disabled={api.conversation.typing} onClick={() => setModo(m)}>
                {m === "ia" ? "IA" : "Roteiro"}
              </button>
            ))}
          </div>
          <button type="button" className="wa-ghost" disabled={api.conversation.typing} onClick={api.reiniciar}>
            Reiniciar
          </button>
          <a className="wa-ghost" href={PLATAFORMA} target="_blank" rel="noreferrer">
            Plataforma ↗
          </a>
        </div>
      </div>

      <p className="wa-banner">
        Demonstração fictícia. Sem Cloud API, sem número registrado, sem envio real pelo WhatsApp. O histórico é enviado ao backend para gerar respostas.
        {modo === "ia"
          ? ` Modo IA: o agente negociador (Claude via Bedrock) conversa com o contrato fictício ${contrato}; valores vêm das ferramentas determinísticas do motor.`
          : " Roteiro assistido: a IA sugere em privado; o negociador edita e aprova antes de aparecer para o cliente. Conversa e rascunho ficam salvos neste navegador; Reiniciar limpa esta demonstração."}
      </p>

      <main className={`wa-stage${effective.length > 1 ? " is-pair" : ""}`}>
        {effective.map((screen) =>
          screen === "cliente" ? (
            <ClientScreen key="cliente" api={api} />
          ) : (
            <BusinessScreen key="business" api={api} nome={ctx.nome} contrato={contrato} humanApproval={modo === "roteiro"} />
          ),
        )}
      </main>
    </div>
  );
}
