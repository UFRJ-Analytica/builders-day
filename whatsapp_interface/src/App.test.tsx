// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "./App";

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ sugestao: "Texto para revisão", cache: { hit: false, chave: "k" }, agente: "negociador_assistente" }))));
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  history.replaceState({}, "", "/?agente=roteiro&contrato=4154074073&view=ambos");
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });
it("bloqueia troca de modo e reinício enquanto a chamada autônoma está em andamento", async () => {
  history.replaceState({}, "", "/?agente=ia&contrato=4154074073&view=ambos");
  let resolve!: (value: Response) => void;
  const state = { sessao_id: "s-busy", mensagens: [], encerrado: false, aguardando_cliente: true };
  vi.stubGlobal("fetch", vi.fn((path: string) => path.endsWith("iniciar")
    ? new Promise<Response>(r => { resolve = r; })
    : Promise.resolve(new Response(JSON.stringify(state)))));
  await act(async () => root.render(<App />));
  const input = container.querySelector<HTMLInputElement>('.wa-composer input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Oi");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => input.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  const button = (label: string) => [...container.querySelectorAll("button")].find(b => b.textContent === label)!;
  expect(button("Roteiro").disabled).toBe(true);
  expect(button("IA").disabled).toBe(true);
  expect(button("Reiniciar").disabled).toBe(true);
  await act(async () => button("Roteiro").click());
  expect(container.querySelector('.wa-copilot')).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => resolve(new Response(JSON.stringify(state))));
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(button("Roteiro").disabled).toBe(false);
  expect(button("Reiniciar").disabled).toBe(false);
});
it("App conecta Roteiro ao copiloto e recupera rascunho ao voltar do modo IA sem mutações", async () => {
  await act(async () => root.render(<App />));
  const generate = [...container.querySelectorAll("button")].find(b => b.textContent === "Gerar sugestão IA");
  expect(generate).toBeDefined();
  await act(async () => generate?.click());
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/api/copiloto/sugerir");
  const button = (label: string) => [...container.querySelectorAll("button")].find(b => b.textContent === label)!;
  await act(async () => button("IA").click());
  await act(async () => button("Roteiro").click());
  expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("Texto para revisão");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[role="log"]')?.textContent).not.toContain("Texto para revisão");
});
