/* Agente de mobilidade: chama o backend FastAPI (POST /api/chat).
   O backend roda o agente (DeepSeek via OpenRouter) com as ferramentas de
   geocodificação, rotas e previsão de chegada. A localização atual do
   navegador vai junto como origem padrão (decisão D6), quando o usuário permite. */
import type { AgentContext, AgentInput, AgentReply, WhatsAppAgent } from "./agent";

type Fetcher = (input: string, init: RequestInit) => Promise<Response>;
export interface Local { lat: number; lon: number }

const aviso = (text: string): AgentReply => ({ body: { kind: "aviso", text } });
const texto = (text: string): AgentReply => ({ body: { kind: "texto", text }, delayMs: 200 });

/** Pede a posição ao navegador uma vez; sem permissão, segue sem localização. */
export function localizacaoAtual(timeoutMs = 8000): Promise<Local | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 },
    );
  });
}

/** Identificador estável do usuário neste navegador (perfil e pedidos ficam no backend). */
export function usuarioId(): string {
  const chave = "mobilidade-usuario-id";
  try {
    let id = localStorage.getItem(chave);
    if (!id) {
      id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
      localStorage.setItem(chave, id);
    }
    return id;
  } catch {
    return "anonimo";
  }
}

export function createMobilidadeAgent(
  fetcher: Fetcher = (i, r) => fetch(i, r),
  local: () => Promise<Local | null> = localizacaoAtual,
): WhatsAppAgent {
  let avisouLocal = false;
  return {
    id: "mobilidade",
    rotulo: "Assistente de mobilidade (IA)",
    abrir: (_ctx: AgentContext) => [
      texto(`Olá! Sou o assistente de ônibus do Rio. Me diga para onde você quer ir e quando (agora ou um horário marcado). Uso a sua localização atual como ponto de partida, se você permitir.`),
    ],
    async responder({ ultima }: AgentInput): Promise<AgentReply[]> {
      const mensagem = ultima.body.kind === "texto" ? ultima.body.text : "";
      if (!mensagem.trim()) return [];
      const pos = await local();
      try {
        const r = await fetcher("/api/chat", {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ usuario_id: usuarioId(), mensagem, lat: pos?.lat ?? null, lon: pos?.lon ?? null }),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const dados = (await r.json()) as { resposta?: unknown };
        if (typeof dados.resposta !== "string" || !dados.resposta.trim()) throw new Error("resposta vazia");
        const replies = [texto(dados.resposta)];
        if (!pos && !avisouLocal) {
          avisouLocal = true;
          replies.unshift(aviso("Sem acesso à sua localização: informe também de onde você vai sair."));
        }
        return replies;
      } catch {
        return [aviso("Não consegui falar com o assistente agora. Tente de novo em instantes.")];
      }
    },
  };
}

export const mobilidadeAgent = createMobilidadeAgent();
