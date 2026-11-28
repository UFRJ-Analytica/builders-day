// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useConversation, type ConversationApi } from "./useConversation";
import type { WhatsAppAgent } from "./agent";
import { BusinessScreen } from "../screens/BusinessScreen";
import { ClientScreen } from "../screens/ClientScreen";

const ctx = { contrato: "4154074073", nome: "Caio" };
let api: ConversationApi;
let root: Root;
const agent: WhatsAppAgent = { id: "test", rotulo: "test", abrir: () => [], responder: vi.fn(async () => []) };
function Harness({ contrato = ctx.contrato, screens = false }: { contrato?: string; screens?: boolean }) {
  api = useConversation(agent, { ...ctx, contrato }, { humanApproval: true, scope: `roteiro:${contrato}` });
  return screens ? <><BusinessScreen api={api} nome={ctx.nome} contrato={contrato} humanApproval /><ClientScreen api={api} /></> : null;
}
const answer = () => new Response(JSON.stringify({ sugestao: "Podemos conversar?", cache: { hit: true, chave: "k" }, agente: "negociador_assistente" }));
let container: HTMLDivElement;
async function mount(contrato = ctx.contrato, screens = false) {
  container = document.createElement("div");
  root = createRoot(container);
  await act(async () => root.render(<Harness contrato={contrato} screens={screens} />));
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => answer()));
  vi.stubGlobal("BroadcastChannel", undefined);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(async () => { await act(async () => root?.unmount()); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("roteiro com aprovação humana", () => {
  it("o botão Cancelar descarta a geração e ignora sua resposta tardia no DOM", async () => {
    let resolve!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(r => { resolve = r; })));
    await mount(ctx.contrato, true);
    const button = (label: string) => [...container.querySelectorAll("button")].find(b => b.textContent?.trim() === label)!;
    await act(async () => button("Gerar sugestão IA").click());
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Gerando sugestão");
    await act(async () => button("Cancelar").click());
    await act(async () => resolve(answer()));
    expect(container.querySelector("textarea")).toBeNull();
    expect(container.querySelector('[role="log"]')?.textContent).not.toContain("Podemos conversar?");
    expect(api.conversation.messages).toHaveLength(0);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("exibe rascunho privado editável e botão explícito de aprovação no Business", async () => {
    await mount(ctx.contrato, true);
    await act(async () => api.enviarCliente("Olá"));
    const editor = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Sugestão da IA — revise antes de enviar"]');
    expect(editor?.value).toBe("Podemos conversar?");
    const logs = container.querySelectorAll('[role="log"]');
    expect(logs).toHaveLength(2);
    expect(logs[1].textContent).not.toContain("Podemos conversar?");
    const approve = [...container.querySelectorAll("button")].find(b => b.textContent === "Aprovar e enviar");
    expect(approve).toBeDefined();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(editor, "Texto editado no Business");
      editor!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(api.conversation.assistant?.draft).toBe("Texto editado no Business");
    await act(async () => approve?.click());
    expect(logs[1].textContent).toContain("Texto editado no Business");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("consulta só o copiloto e mantém sugestão fora das mensagens até aprovação explícita", async () => {
    await mount();
    await act(async () => api.enviarCliente("Olá"));
    expect(agent.responder).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
    const [path, init] = vi.mocked(fetch).mock.calls[0];
    expect(path).toBe("/api/copiloto/sugerir");
    expect(JSON.parse(String(init?.body))).toEqual({ id_contrato: ctx.contrato, mensagens: [{ papel: "cliente", texto: "Olá" }] });
    expect(api.conversation.messages.map(m => m.from)).toEqual(["cliente"]);
    expect(api.conversation.assistant?.draft).toBe("Podemos conversar?");
    await act(async () => api.editarSugestao("Mensagem revisada"));
    expect(api.conversation.messages).toHaveLength(1);
    await act(async () => { api.aprovarSugestao(); api.aprovarSugestao(); });
    expect(api.conversation.messages.map(m => "text" in m.body ? m.body.text : "")).toEqual(["Olá", "Mensagem revisada"]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("recupera rascunho editado sem refazer chamadas e separa contratos", async () => {
    await mount();
    await act(async () => api.enviarCliente("Oi"));
    await act(async () => api.editarSugestao("Revisado"));
    await act(async () => root.unmount());
    await mount();
    expect(api.conversation.assistant?.draft).toBe("Revisado");
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
    await mount("0000000000");
    expect(api.conversation.messages).toEqual([]);
    expect(api.conversation.assistant).toBeUndefined();
  });
  it("descarta resposta atrasada após reiniciar", async () => {
    let resolve!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(r => { resolve = r; })));
    await mount();
    await act(async () => api.enviarCliente("Oi"));
    await act(async () => api.reiniciar());
    await act(async () => resolve(answer()));
    expect(api.conversation.messages).toEqual([]);
    expect(api.conversation.assistant?.draft).toBeUndefined();
  });
  it("uma nova fala invalida rascunho e só a resposta mais recente pode ser aprovada", async () => {
    await mount();
    await act(async () => api.enviarCliente("Oi"));
    let resolve!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(r => { resolve = r; })));
    await act(async () => api.enviarCliente("Mais uma informação"));
    await act(async () => api.aprovarSugestao());
    expect(api.conversation.messages.every(m => m.from === "cliente")).toBe(true);
    await act(async () => resolve(answer()));
    expect(api.conversation.assistant?.status).toBe("ready");
  });
  it("falha sem publicar ou tentar endpoint autônomo", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("offline", { status: 503 })));
    await mount();
    await act(async () => api.enviarCliente("Oi"));
    expect(api.conversation.assistant?.status).toBe("error");
    expect(api.conversation.messages).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("recupera geração interrompida como erro, sem repetir solicitação ao recarregar", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    await mount();
    await act(async () => api.enviarCliente("Oi"));
    expect(api.conversation.assistant?.status).toBe("loading");
    await act(async () => root.unmount());
    await mount();
    expect(api.conversation.assistant?.status).toBe("error");
    expect(api.conversation.assistant?.error).toContain("interrompida");
    expect(api.conversation.typing).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("cancelar ou responder manualmente invalida uma sugestão ainda em geração", async () => {
    let resolve!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(r => { resolve = r; })));
    await mount();
    await act(async () => api.enviarCliente("Oi"));
    await act(async () => api.descartarSugestao());
    await act(async () => resolve(answer()));
    expect(api.conversation.assistant).toBeUndefined();
    await act(async () => { api.gerarSugestao(); });
    await act(async () => api.enviarEmpresa("Resposta humana"));
    await act(async () => resolve(answer()));
    expect(api.conversation.assistant).toBeUndefined();
    expect(api.conversation.messages).toHaveLength(2);
    expect(api.conversation.messages.at(-1)?.body).toEqual({ kind: "texto", text: "Resposta humana" });
  });
  it("resposta mais antiga não sobrescreve sugestão da fala mais recente", async () => {
    const pending: ((value: Response) => void)[] = [];
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(r => pending.push(r))));
    await mount();
    await act(async () => api.enviarCliente("Primeira fala"));
    await act(async () => api.enviarCliente("Segunda fala"));
    await act(async () => pending[1](answer()));
    await act(async () => pending[0](new Response(JSON.stringify({ sugestao: "Sugestão velha", cache: { hit: false, chave: "old" }, agente: "negociador_assistente" }))));
    expect(api.conversation.assistant?.draft).toBe("Podemos conversar?");
    expect(api.conversation.messages).toHaveLength(2);
  });
  it("valida o contrato da resposta e não transforma JSON arbitrário em mensagem", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ sugestao: "Não confiável" }))));
    await mount();
    await act(async () => api.enviarCliente("Oi"));
    expect(api.conversation.assistant?.status).toBe("error");
    await act(async () => api.aprovarSugestao());
    expect(api.conversation.messages).toHaveLength(1);
  });
  it("mantém a conversa em memória quando o navegador bloqueia armazenamento", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloqueado"); });
    await mount();
    await act(async () => api.enviarCliente("Oi"));
    await act(async () => api.aprovarSugestao());
    expect(api.conversation.messages).toHaveLength(2);
    vi.restoreAllMocks();
  });
});
