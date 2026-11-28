/* WhatsApp do cliente: a ponta de quem recebe o contato.
   Aqui ficam as respostas rápidas, porque é o cliente que escolhe o caminho. */
import { Composer, ChatHeader, MessageList, QuickReplies } from "../components/Chat";
import { PhoneFrame } from "../components/PhoneFrame";
import type { ConversationApi } from "../chat/useConversation";

export function ClientScreen({ api }: { api: ConversationApi }) {
  const { conversation, enviarCliente } = api;
  return (
    <PhoneFrame label="WhatsApp do cliente (simulado)">
      <ChatHeader
        title="Assistente de ônibus · Rio"
        sub="Monitor da Mobilidade · simulado"
        typing={conversation.typing}
        avatar="marca"
      />
      <MessageList conversation={conversation} perspective="cliente" />
      <div className="wa-foot">
        <QuickReplies quicks={conversation.quicks} onPick={(quick) => enviarCliente(quick.label, quick.tag)} />
        <Composer
          onSend={(text) => enviarCliente(text)}
          placeholder="Digite uma mensagem"
          disabled={conversation.optOut}
          busy={conversation.typing}
        />
      </div>
    </PhoneFrame>
  );
}
