/* Agente de IA real da simulação: o mesmo grafo LangGraph da plataforma.
   Usa /api/conversas na mesma origem. O código de acesso fica só em memória
   do módulo (nunca storage/URL). Sem retry: erro incerto bloqueia a sessão
   até Reiniciar, para não duplicar efeitos (acordo, boleto). Valores vêm das
   ferramentas determinísticas do backend, nunca deste cliente. */
import type { AgentContext, AgentInput, AgentReply, WhatsAppAgent } from "./agent";

type Fetcher = (input: string, init: RequestInit) => Promise<Response>;
interface Turno { papel: "empresa" | "cliente"; texto: string }
interface Estado { sessao_id: string; mensagens: Turno[]; encerrado: boolean; aguardando_cliente: boolean }

let token = "";
export function setCoreAccessCode(value: string) { token = value.trim(); }
export function hasCoreAccessCode() { return token.length > 0; }

const aviso = (text: string): AgentReply => ({ body: { kind: "aviso", text } });
const texto = (text: string): AgentReply => ({ body: { kind: "texto", text }, delayMs: 250 });

function parse(value: unknown): Estado {
  const v = value as Partial<Estado> | null;
  if (!v || typeof v.sessao_id !== "string" || !Array.isArray(v.mensagens) || typeof v.encerrado !== "boolean" ||
      !v.mensagens.every((m) => m && (m.papel === "empresa" || m.papel === "cliente") && typeof m.texto === "string")) {
    throw new Error("resposta inválida");
  }
  return v as Estado;
}

export function createCoreAgent(fetcher: Fetcher = (i, r) => fetch(i, r)): WhatsAppAgent {
  let sessao: string | null = null;
  let mostradas = 0;
  let bloqueado = false;
  let encerrado = false;

  async function post(path: string, body: unknown): Promise<Estado> {
    const response = await fetcher(`/api/conversas/${path}`, {
      method: "POST", cache: "no-store", redirect: "error",
      // A conversa não exige mais código; se houver um, segue junto (compatível com servidores antigos).
      headers: { "Content-Type": "application/json", Accept: "application/json", ...(token ? { "X-Workshop-Token": token } : {}) },
      body: JSON.stringify(body),
    });
    if (response.status === 401 || response.status === 403) throw Object.assign(new Error("acesso"), { acesso: true });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parse(await response.json());
  }

  function novas(estado: Estado): AgentReply[] {
    const empresa = estado.mensagens.filter((m) => m.papel === "empresa");
    const replies = empresa.slice(mostradas).map((m) => texto(m.texto));
    mostradas = empresa.length;
    encerrado = estado.encerrado;
    if (estado.encerrado) replies.push(aviso("Conversa encerrada pelo agente. Use Reiniciar para começar outra."));
    return replies;
  }

  return {
    id: "ia",
    rotulo: "Agente de IA (Bedrock)",
    abrir: (_ctx: AgentContext) => {
      sessao = null; mostradas = 0; bloqueado = false; encerrado = false;
      return [aviso("Agente de IA conectado ao motor de negociação. Escreva uma mensagem para começar. Nada é enviado de verdade; respostas levam alguns segundos.")];
    },
    async responder({ ultima, ctx }: AgentInput): Promise<AgentReply[]> {
      if (bloqueado) return [aviso("O resultado da última solicitação não foi confirmado. Use Reiniciar antes de continuar; não repita a mensagem.")];
      if (encerrado) return [aviso("Conversa encerrada. Use Reiniciar para começar outra.")];
      const mensagem = ultima.body.kind === "texto" ? ultima.body.text : "";
      if (!mensagem.trim()) return [];
      const replies: AgentReply[] = [];
      try {
        if (!sessao) {
          const inicio = await post("iniciar", { id_contrato: ctx.contrato });
          sessao = inicio.sessao_id;
          replies.push(...novas(inicio));
          if (inicio.encerrado) return replies;
        }
        const resposta = await post("mensagem", { sessao_id: sessao, mensagem, mensagem_id: ultima.id });
        replies.push(...novas(resposta));
        return replies;
      } catch (error) {
        if ((error as { acesso?: boolean }).acesso) {
          sessao = null; mostradas = 0;
          return [...replies, aviso("Código de acesso IA inválido. Corrija no topo da tela e envie de novo.")];
        }
        bloqueado = true;
        return [...replies, aviso("Não foi possível confirmar a resposta do agente. Use Reiniciar; não repita a mensagem.")];
      }
    },
  };
}

export const coreAgent = createCoreAgent();
