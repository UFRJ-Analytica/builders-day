/* Uma bolha da conversa, vista de uma das duas pontas.
   A mesma mensagem fica à direita na tela de quem a enviou e à esquerda na
   outra — é a única diferença entre as duas telas. */
import { brl, hhmm, parcelLabel, type Message, type Party, type Plan } from "../chat/types";

function Ticks({ delivery }: { delivery: Message["delivery"] }) {
  const label = delivery === "lido" ? "lida" : delivery === "entregue" ? "entregue" : "enviada";
  return (
    <span className={`wa-ticks wa-ticks-${delivery}`} role="img" aria-label={label}>
      {delivery === "enviado" ? "✓" : "✓✓"}
    </span>
  );
}

function PlanRow({ plan, forma }: { plan: Plan; forma: string }) {
  const parcelas = Number(plan.qtde_parcelas);
  const parcelado = Number.isFinite(parcelas) && parcelas > 0;
  return (
    <li className="wa-plan">
      <span className="wa-plan-head">
        <b>{forma}</b> <span className="wa-plan-mode">{parcelLabel(plan)}</span>
      </span>
      <span className="wa-plan-total">{brl(plan.valor_total)}</span>
      <span className="wa-plan-detail">
        {parcelado ? (
          <>
            entrada {brl(plan.valor_entrada)} + {parcelas}× {brl(plan.valor_parcela)}
          </>
        ) : (
          <>pagamento único de {brl(plan.valor_entrada)}</>
        )}
        {plan.vencimento_entrada ? ` · vence ${plan.vencimento_entrada.split("-").reverse().join("/")}` : null}
      </span>
      <span className="wa-plan-code">{plan.codigo_plano}</span>
    </li>
  );
}

export function Bubble({ message, perspective }: { message: Message; perspective: Party }) {
  const out = message.from === perspective;
  const body = message.body;

  if (body.kind === "aviso") {
    return (
      <li className="wa-notice">
        <p>{comLinks(body.text)}</p>
      </li>
    );
  }

  return (
    <li className={`wa-row ${out ? "is-out" : "is-in"}`}>
      <div className="wa-bubble">
        {body.kind === "template" ? (
          <p className="wa-template-tag">
            template · <span className="wa-mono">{body.nome}</span>
          </p>
        ) : null}

        {body.kind === "texto" || body.kind === "template" ? <p className="wa-text">{comLinks(body.text)}</p> : null}

        {body.kind === "condicoes" ? (
          <div className="wa-card">
            <p className="wa-card-title">Condições disponíveis</p>
            <p className="wa-card-total">
              <span>Total atualizado</span>
              <b>{brl(body.conditions.total)}</b>
            </p>
            <ul className="wa-plans">
              {body.conditions.boleto.map((plan) => (
                <PlanRow key={plan.codigo_plano} plan={plan} forma="Boleto" />
              ))}
              {body.conditions.cartao.map((plan) => (
                <PlanRow key={plan.codigo_plano} plan={plan} forma="Cartão" />
              ))}
            </ul>
            <p className="wa-card-foot">
              Motor local · fictício
              {body.conditions.dataReferencia ? ` · ref. ${body.conditions.dataReferencia.split("-").reverse().join("/")}` : null}
            </p>
          </div>
        ) : null}

        {body.kind === "termos" ? (
          <div className="wa-card">
            <p className="wa-card-title">Termos para confirmar</p>
            <ul className="wa-plans">
              <PlanRow plan={body.plan} forma={body.forma === "boleto" ? "Boleto" : "Cartão"} />
            </ul>
            <p className="wa-card-foot">
              Nada é confirmado sem o seu aceite
              {body.dataReferencia ? ` · ref. ${body.dataReferencia.split("-").reverse().join("/")}` : null}
            </p>
          </div>
        ) : null}

        {body.kind === "template" && body.footer ? <p className="wa-template-foot">{body.footer}</p> : null}

        <span className="wa-meta">
          <time dateTime={new Date(message.at).toISOString()}>{hhmm(message.at)}</time>
          {out ? <Ticks delivery={message.delivery} /> : null}
        </span>
      </div>
    </li>
  );
}

/** Transforma URLs do texto em links clicáveis (ex.: o link do mapa no fim de um plano de viagem). */
function comLinks(texto: string) {
  const partes = texto.split(/(https?:\/\/[^\s]+)/g);
  return partes.map((p, i) =>
    /^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer" style={{ color: "#027EB5", wordBreak: "break-all" }}>{p}</a> : p,
  );
}
