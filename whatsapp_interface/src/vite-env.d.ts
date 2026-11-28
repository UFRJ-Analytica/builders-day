/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "roteiro" (padrão) usa a máquina de estados; outro valor recusa explicitamente. */
  readonly VITE_ZAP_AGENT?: string;
  /** Endereço da plataforma, para o link de volta. */
  readonly VITE_PLATAFORMA_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
