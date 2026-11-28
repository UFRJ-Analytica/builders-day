/* Raiz da simulação de WhatsApp do Monitor da Mobilidade.
   Duas pontas da mesma conversa: o WhatsApp do passageiro e a conta comercial
   do assistente. As respostas vêm do agente do backend (POST /api/chat).
   Mobile-first: no celular uma tela por vez; a partir de 1024px lado a lado. */
import { useEffect, useMemo, useState } from "react";
import { mobilidadeAgent } from "./chat/mobilidade";
import { useConversation } from "./chat/useConversation";
import { readContextFromLocation, type View } from "./context";
import { BusinessScreen } from "./screens/BusinessScreen";
import { ClientScreen } from "./screens/ClientScreen";
import "./styles/app.css";

const PLATAFORMA = import.meta.env.VITE_PLATAFORMA_URL ?? "/";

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
  const agentCtx = useMemo(() => ({ contrato: "mobilidade", nome: ctx.nome }), [ctx.nome]);
  const api = useConversation(mobilidadeAgent, agentCtx, { humanApproval: false, scope: "mobilidade" });
  const wide = useWide();
  const [view, setView] = useState<View>(ctx.view);

  const effective: Exclude<View, "ambos">[] =
    view === "ambos" && wide ? ["cliente", "business"] : view === "ambos" ? ["cliente"] : [view];
  const tabs: { id: View; label: string }[] = [
    { id: "cliente", label: "Passageiro" },
    { id: "business", label: "Assistente" },
    ...(wide ? [{ id: "ambos" as View, label: "Lado a lado" }] : []),
  ];

  return (
    <div className="wa-root">
      <div className="wa-topbar">
        <p className="wa-topbar-title">
          Monitor da Mobilidade <span>· simulação de WhatsApp</span>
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
          <button type="button" className="wa-ghost" disabled={api.conversation.typing} onClick={api.reiniciar}>
            Reiniciar
          </button>
          <a className="wa-ghost" href={PLATAFORMA}>
            Mapa ↗
          </a>
        </div>
      </div>

      <p className="wa-banner">
        Simulação: nenhuma mensagem sai pelo WhatsApp. As respostas vêm do assistente de mobilidade (IA), que consulta o GPS
        ao vivo dos ônibus da SMTR, o GTFS e o modelo de previsão de chegada. Respostas levam alguns segundos.
      </p>

      <main className={`wa-stage${effective.length > 1 ? " is-pair" : ""}`}>
        {effective.map((screen) =>
          screen === "cliente" ? (
            <ClientScreen key="cliente" api={api} />
          ) : (
            <BusinessScreen key="business" api={api} nome={ctx.nome} contrato="passageiro" humanApproval={false} />
          ),
        )}
      </main>
    </div>
  );
}
