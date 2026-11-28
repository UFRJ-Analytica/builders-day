/* Marca DealX na simulação de WhatsApp.
   ------------------------------------------------------------------
   Espelha frontend/plataforma/src/components/brand/Logo.tsx: o "D" com a
   lâmina diagonal e o nome com o X destacado.

   A duplicação é proposital: são dois builds Vite independentes, sem pacote
   compartilhado. SE A MARCA MUDAR, trocar nos dois lugares — aqui e em
   Logo.tsx. Nenhum logotipo ou marca da Meta é reproduzido.

   O nome do arquivo seguiu `DesenrolaMark` para não quebrar os imports
   existentes; o conteúdo é DealX. */

let seq = 0;

export function DealXGlyph({ size = 24 }: { size?: number }) {
  const uid = `wx${(seq += 1)}`;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="Monitor da Mobilidade">
      <defs>
        <linearGradient id={`${uid}g`} x1="0" y1="32" x2="32" y2="0">
          <stop offset="0" stopColor="#00a354" />
          <stop offset="1" stopColor="#00e676" />
        </linearGradient>
        <mask id={`${uid}m`}>
          <rect width="32" height="32" fill="#fff" />
          <path d="M20.5 2 7 30h4.6L25.1 2Z" fill="#000" />
        </mask>
      </defs>
      <path
        d="M5 3h9.5a13 13 0 0 1 0 26H5Zm5.2 5v16h4.1a8 8 0 0 0 0-16Z"
        fill={`url(#${uid}g)`}
        mask={`url(#${uid}m)`}
      />
    </svg>
  );
}

/** Mantido como alias: telas antigas importam este nome. */
export const DesenrolaGlyph = DealXGlyph;

export function DesenrolaAvatar({ size = 40 }: { size?: number }) {
  return (
    <span className="wa-avatar" style={{ width: size, height: size }} aria-hidden="true">
      <DealXGlyph size={Math.round(size * 0.58)} />
    </span>
  );
}

export function DesenrolaMark({ sub }: { sub?: string }) {
  return (
    <span className="wa-mark">
      <span className="wa-mark-name">
        <DealXGlyph size={17} />
        Mobilidade<small> Rio</small>
      </span>
      {sub ? <span className="wa-mark-sub">{sub}</span> : null}
    </span>
  );
}
