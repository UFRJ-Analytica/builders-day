/* WhatsApp Business do Desenrola.IA: a ponta da empresa.
   A sugestão do copiloto fica privada até o operador revisar e aprovar. */
import { DesenrolaMark } from "../brand/DesenrolaMark";
import { Composer, ChatHeader, MessageList } from "../components/Chat";
import { PhoneFrame } from "../components/PhoneFrame";
import type { ConversationApi } from "../chat/useConversation";

export function BusinessScreen({ api, nome, contrato, humanApproval = false }: { api: ConversationApi; nome: string; contrato: string; humanApproval?: boolean }) {
  const { conversation, enviarEmpresa } = api;
  const assistant = conversation.assistant;
  const stale = assistant?.source !== conversation.messages.map(m => m.id).join("|");
  return (
    <PhoneFrame label="WhatsApp Business do Desenrola.IA (simulado)">
      <div className="wa-biz-strip">
        <DesenrolaMark sub="WhatsApp Business · simulado" />
        <span className="wa-biz-contract">{contrato}</span>
      </div>
      <ChatHeader
        title={nome}
        sub={conversation.optOut ? "pediu para não ser contatado" : "cliente · carteira fictícia"}
        typing={false}
        avatar="pessoa"
      />
      <MessageList conversation={conversation} perspective="empresa" />
      <div className="wa-foot">
        {humanApproval ? (
          <section className="wa-copilot" aria-label="Copiloto do negociador">
            <div className="wa-copilot-title"><b>Copiloto IA · revisão humana</b>
              {assistant?.status === "ready" && assistant.cacheHit ? <small>Cache do servidor</small> : null}
            </div>
            <p className="wa-agent-note">Só o negociador vê este rascunho. Nada é enviado sem sua aprovação.</p>
            <p role="status" className="wa-agent-note">
              {assistant?.status === "loading" ? "Gerando sugestão… pode levar alguns segundos. Você pode cancelar ou responder manualmente."
                : assistant?.status === "error" ? assistant.error : "Revise a mensagem e as condições antes de enviar."}
            </p>
            {assistant?.status === "ready" ? <textarea
              aria-label="Sugestão da IA — revise antes de enviar"
              value={assistant.draft}
              onChange={event => api.editarSugestao(event.target.value)}
              rows={4} disabled={conversation.optOut || stale}
            /> : null}
            <div className="wa-copilot-actions">
              {assistant?.status === "ready" ? <button type="button" className="wa-approve"
                disabled={conversation.optOut || stale || !assistant.draft.trim()}
                onClick={api.aprovarSugestao}>Aprovar e enviar</button> : null}
              {assistant?.status === "loading" ? null : <button type="button" className="wa-ghost"
                disabled={conversation.optOut} onClick={api.gerarSugestao}>
                {assistant ? "Gerar novamente" : "Gerar sugestão IA"}
              </button>}
              {assistant ? <button type="button" className="wa-ghost" onClick={api.descartarSugestao}>
                {assistant.status === "loading" ? "Cancelar" : "Descartar"}
              </button> : null}
            </div>
          </section>
        ) : null}
        {conversation.typing ? <p className="wa-agent-note">O agente está respondendo…</p> : null}
        {conversation.optOut ? (
          <p className="wa-agent-note wa-agent-stop">
            Contato interrompido a pedido do cliente. O roteiro não responde mais.
          </p>
        ) : null}
        <Composer
          onSend={enviarEmpresa}
          placeholder="Responder como operador"
          disabled={conversation.optOut}
        />
      </div>
    </PhoneFrame>
  );
}
