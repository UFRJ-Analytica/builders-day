"""Cliente do modelo conversacional via OpenRouter (modelo DeepSeek).

A API do OpenRouter segue o formato de chat completions da OpenAI, com suporte a
ferramentas (tool calling), que o agente usa para chamar o modelo de chegada,
o detector de eventos e a recomendação de rotas.

Configuração (variáveis de ambiente ou arquivo backend/.env):
    OPENROUTER_API_KEY   chave da conta no OpenRouter (obrigatória)
    OPENROUTER_MODEL     id do modelo no OpenRouter (padrão: deepseek/deepseek-v4.1-flash-1017)
    OPENROUTER_TIMEOUT   segundos por requisição (padrão: 60)
    OPENROUTER_REASONING liga o raciocínio do modelo (padrão: 1)

Com o raciocínio ligado, a mensagem do assistente volta com `reasoning_details`.
Ela deve ser devolvida sem alteração no histórico, para o modelo continuar o raciocínio
de onde parou; `RespostaLLM.mensagem` já guarda a mensagem crua para isso.

Uso:
    from agente.llm import ClienteLLM
    llm = ClienteLLM()
    resp = llm.chat([{"role": "user", "content": "Olá"}])
    print(resp.texto)
"""
import json, os, time, urllib.error, urllib.request
from dataclasses import dataclass, field

URL = "https://openrouter.ai/api/v1/chat/completions"
MODELO_PADRAO = "deepseek/deepseek-v4.1-flash-1017"


def _carrega_env():
    """Lê backend/.env (CHAVE=valor por linha) sem sobrescrever o que já está no ambiente."""
    caminho = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env")
    if not os.path.exists(caminho): return
    with open(caminho, encoding="utf-8") as f:
        for linha in f:
            linha = linha.strip()
            if not linha or linha.startswith("#") or "=" not in linha: continue
            k, v = linha.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


class ErroLLM(RuntimeError):
    pass


@dataclass
class ChamadaFerramenta:
    id: str
    nome: str
    argumentos: dict


@dataclass
class RespostaLLM:
    texto: str
    chamadas: list = field(default_factory=list)   # lista de ChamadaFerramenta
    mensagem: dict = field(default_factory=dict)   # mensagem crua do assistente, para devolver ao histórico
    uso: dict = field(default_factory=dict)


class ClienteLLM:
    def __init__(self, modelo=None, chave=None, timeout=None, tentativas=3):
        _carrega_env()
        self.chave = chave or os.environ.get("OPENROUTER_API_KEY")
        self.modelo = modelo or os.environ.get("OPENROUTER_MODEL", MODELO_PADRAO)
        self.timeout = float(timeout or os.environ.get("OPENROUTER_TIMEOUT", 60))
        self.tentativas = tentativas
        self.raciocinio = os.environ.get("OPENROUTER_REASONING", "1") not in ("0", "false", "False", "")
        if not self.chave:
            raise ErroLLM("Defina OPENROUTER_API_KEY no ambiente ou em backend/.env")

    def chat(self, mensagens, ferramentas=None, temperatura=None, max_tokens=None):
        """Envia o histórico e devolve RespostaLLM.

        mensagens: lista no formato OpenAI ({"role": "system"|"user"|"assistant"|"tool", "content": ...}).
        ferramentas: lista de {"type": "function", "function": {"name", "description", "parameters"}}.
        """
        corpo = {"model": self.modelo, "messages": mensagens}
        if temperatura is not None: corpo["temperature"] = temperatura
        if max_tokens is not None: corpo["max_tokens"] = max_tokens
        if self.raciocinio: corpo["reasoning"] = {"enabled": True}
        if ferramentas:
            corpo["tools"] = ferramentas; corpo["tool_choice"] = "auto"
        dados = self._post(corpo)
        try:
            msg = dados["choices"][0]["message"]
        except (KeyError, IndexError):
            raise ErroLLM(f"Resposta inesperada do OpenRouter: {json.dumps(dados)[:500]}")
        chamadas = []
        for c in msg.get("tool_calls") or []:
            try: args = json.loads(c["function"].get("arguments") or "{}")
            except json.JSONDecodeError: args = {}
            chamadas.append(ChamadaFerramenta(c["id"], c["function"]["name"], args))
        # devolvida ao histórico sem alteração, incluindo reasoning_details e tool_calls
        historico = {k: v for k, v in msg.items() if k in ("role", "content", "tool_calls", "reasoning_details")}
        historico.setdefault("role", "assistant")
        return RespostaLLM(msg.get("content") or "", chamadas, historico, dados.get("usage", {}))

    def _post(self, corpo):
        req = urllib.request.Request(
            URL, data=json.dumps(corpo).encode("utf-8"), method="POST",
            headers={"Authorization": f"Bearer {self.chave}", "Content-Type": "application/json",
                     "X-Title": "Monitor Inteligente da Mobilidade"})
        ultimo = None
        for i in range(self.tentativas):
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    return json.loads(r.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                ultimo = f"HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:500]}"
                if e.code not in (408, 429, 500, 502, 503, 504): break
            except (urllib.error.URLError, TimeoutError) as e:
                ultimo = str(e)
            time.sleep(2 ** i)
        raise ErroLLM(f"Falha ao chamar o OpenRouter: {ultimo}")


def executa_com_ferramentas(llm, mensagens, ferramentas, funcoes, max_passos=6):
    """Laço do agente: chama o modelo, executa as ferramentas pedidas e repete até a resposta final.

    funcoes: dict nome -> função Python que recebe os argumentos (kwargs) e devolve algo serializável em JSON.
    Devolve (texto_final, mensagens_atualizadas).
    """
    mensagens = list(mensagens)
    for _ in range(max_passos):
        resp = llm.chat(mensagens, ferramentas)
        mensagens.append(resp.mensagem)
        if not resp.chamadas:
            return resp.texto, mensagens
        for c in resp.chamadas:
            f = funcoes.get(c.nome)
            try:
                resultado = f(**c.argumentos) if f else {"erro": f"ferramenta desconhecida: {c.nome}"}
            except Exception as e:  # o erro volta para o modelo decidir o que dizer
                resultado = {"erro": str(e)}
            mensagens.append({"role": "tool", "tool_call_id": c.id, "content": json.dumps(resultado, ensure_ascii=False, default=str)})
    return "Desculpe, não consegui concluir a consulta agora.", mensagens


if __name__ == "__main__":
    # Teste rápido: python -m agente.llm "sua pergunta"
    import sys
    llm = ClienteLLM()
    print(f"modelo: {llm.modelo}")
    print(llm.chat([{"role": "user", "content": " ".join(sys.argv[1:]) or "Responda só: ok"}]).texto)
