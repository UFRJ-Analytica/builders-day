# Simulação de WhatsApp — Desenrola.IA

App React/TypeScript independente que encena o Desenrola.IA atendendo por
WhatsApp, nas duas pontas: a conta **WhatsApp Business** da empresa e o
**WhatsApp do cliente**. Mobile-first: no celular ocupa a tela inteira como
aplicativo, no desktop desenha a moldura do aparelho.

Substitui o caminho pela Cloud API da Meta, que exigia app de desenvolvedor
conectado, perfil de negócio completo, número registrado e template aprovado —
nada disso cabia no prazo. **Nenhuma mensagem sai desta máquina.**

## Rodar

    npm install
    npm run dev          # http://127.0.0.1:5190

As condições de pagamento vêm do motor local. Suba-o antes, na raiz do
repositório, senão a conversa diz que não conseguiu consultar em vez de exibir
valor estimado:

    python3 -B -m backend.plataforma_demo --port 18767 --catalogo-local \
      --gestao-db <scratch>/politicas.sqlite --skills-db <scratch>/skills.sqlite \
      --guardiao-local --acompanhamento-local --outreach-local

O Vite encaminha `/api/` para `http://127.0.0.1:18767`, reescrevendo a origem —
o motor recusa Host/Origin diferentes do próprio, de propósito e sem CORS.
Ajuste o alvo com `DESENROLA_API_TARGET`; só loopback é aceito.

    npm test             # 47 testes
    npm run typecheck
    npm run build

## As duas telas

| Tela | Perspectiva | O que faz |
|---|---|---|
| Cliente | recebe | Respostas rápidas conduzem a conversa; é quem escolhe o caminho. |
| Business | envia | Mesma conversa espelhada, com a marca da conta comercial. O operador pode escrever à mão. |

É **uma conversa só**, vista das duas pontas: a mensagem fica à direita na tela
de quem a enviou e à esquerda na outra. Abas sincronizam por
`BroadcastChannel`, e a conversa sobrevive a recarga via `localStorage`.

`?view=cliente`, `?view=business` ou `?view=ambos` escolhe a tela.
`?contrato=DEMO-001` e `?nome=Maria` definem o contexto. Valor inválido cai no
padrão — a URL é tratada como entrada não confiável.

## Ligação com a plataforma

A plataforma roda na porta 5180 e esta simulação na 5190: **origens
diferentes**, que não compartilham `BroadcastChannel` nem `localStorage`. Por
isso o contexto viaja no link, e não em estado compartilhado. Dois pontos de
entrada, ambos em `frontend/plataforma/src/devedor/zap.ts`:

- **"Fale comigo no WhatsApp"** na landing do portal (`/#/devedor`)
- **"Continuar no WhatsApp"** no cabeçalho da conversa de negociação

Só destino loopback é aceito; qualquer outro cai no padrão, porque um endereço
externo significaria mandar dados para fora. Ajuste com `VITE_ZAP_URL`.

## O agente

`src/chat/agent.ts` define a porta `WhatsAppAgent`. Hoje **não há IA
conectada**: `createScriptedAgent` é uma máquina de estados determinística cujo
estágio sai das marcas (`tag`) das mensagens do cliente, então a mesma conversa
produz sempre a mesma resposta.

Para plugar o agente de verdade, implemente `WhatsAppAgent` num adaptador que
chame o orquestrador do backend e selecione por `VITE_ZAP_AGENT`. Qualquer
valor diferente de `roteiro` cai em `pendingAgent`, que **recusa
explicitamente** em vez de fingir uma chamada de modelo — mesma postura de
`frontend/plataforma/src/devedor/agent.ts`.

O roteiro cobre: abertura por template, consulta de condições, escolha de
plano, termos, confirmação, pedido de atendimento humano, contestação da
dívida e interrupção de contato. Texto livre não é interpretado, e o roteiro
diz isso em vez de improvisar.

## Limites deliberados

- **Nenhum valor é inventado.** Os textos do roteiro não contêm número; valores
  aparecem só nos cartões `condicoes` e `termos`, preenchidos com o que o motor
  devolveu. Motor fora do ar significa conversa sem número algum.
- **Nada é enviado.** Toda mensagem nasce com `simulado: true`. Não há Cloud
  API, número registrado nem template publicado.
- **Opt-out encerra o fio.** Pedido de interrupção para o roteiro e desabilita
  as duas barras de digitação.
- **Nenhuma marca da Meta é reproduzida.** A identidade visual da conta
  comercial é a do Desenrola.IA, portada de `desenrola.css`. O visual lembra um
  mensageiro, mas não usa logotipo de terceiro.
- Os contratos sintéticos são `DEMO-001`, `DEMO-BLOQUEADO` e
  `DEMO-INEXISTENTE`; qualquer outro é recusado pelo motor.
