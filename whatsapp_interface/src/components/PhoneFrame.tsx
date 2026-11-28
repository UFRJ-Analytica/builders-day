/* Moldura de telefone.
   No desktop desenha o aparelho em volta da tela, para a demo parecer um
   aplicativo. No celular a moldura desaparece e a tela ocupa tudo. */
import type { ReactNode } from "react";

export function PhoneFrame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="wa-device" aria-label={label}>
      <div className="wa-device-notch" aria-hidden="true" />
      <div className="wa-screen">{children}</div>
    </section>
  );
}
