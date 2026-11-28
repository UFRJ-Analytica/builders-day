/* Porta do agente da conversa de WhatsApp.
   ----------------------------------------
   Espelha a postura de frontend/plataforma/src/devedor/agent.ts: hoje não há
   IA conectada. `scriptedAgent` é determinístico e cada resposta aparece na
   tela marcada como simulada. O agente de verdade entra implementando
   `WhatsAppAgent` num adaptador que chame o orquestrador do backend, e sendo
   selecionado por VITE_ZAP_AGENT. Qualquer valor diferente de "roteiro" cai em
   `pendingAgent`, que recusa explicitamente em vez de fingir uma chamada. */
import type { Body, Message, Quick } from "./types";

export interface AgentContext {
  /** Contrato em discussão; as condições vêm do motor local para este id. */
  contrato: string;
  /** Primeiro nome exibido na conversa. Fictício. */
  nome: string;
}

export interface AgentReply {
  body: Body;
  /** Respostas rápidas oferecidas depois desta bolha. */
  quicks?: Quick[];
  /** Atraso encenado antes de aparecer, para dar ritmo de conversa. */
  delayMs?: number;
  /** Encerra o fio: o cliente pediu para não ser contatado. */
  optOut?: boolean;
}

export interface AgentInput {
  historico: readonly Message[];
  ultima: Message;
  ctx: AgentContext;
}

export interface WhatsAppAgent {
  readonly id: string;
  readonly rotulo: string;
  /** Abertura da conversa, antes de qualquer mensagem do cliente. */
  abrir(ctx: AgentContext): AgentReply[];
  responder(input: AgentInput): Promise<AgentReply[]>;
}

/** Recusa honesta: usado quando se pede um agente que ainda não existe. */
export const pendingAgent: WhatsAppAgent = {
  id: "pendente",
  rotulo: "Agente não conectado",
  abrir: () => [
    {
      body: {
        kind: "aviso",
        text: "Nenhum agente está conectado a esta simulação. Selecione VITE_ZAP_AGENT=roteiro para usar o roteiro determinístico.",
      },
    },
  ],
  responder: async () => [
    {
      body: {
        kind: "aviso",
        text: "Sem agente conectado, nada é respondido. Esta simulação não gera texto por conta própria.",
      },
    },
  ],
};

/** Seleção por ambiente; o padrão é o roteiro determinístico. */
export function agentFromEnv(scripted: WhatsAppAgent, selecionado: string | undefined): WhatsAppAgent {
  if (selecionado === undefined || selecionado === "roteiro") return scripted;
  return pendingAgent;
}
