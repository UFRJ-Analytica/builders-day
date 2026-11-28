// Sessão da POC: tudo em localStorage. Não há autenticação de verdade.

export type Papel = 'cliente' | 'gestor';

export type Cliente = {
  nome: string;
  cpf: string;
  celular: string;
  email: string;
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  lon: number;
  lat: number;
  linhas: string[];
  horarioIda: string;
  horarioVolta: string;
  alertasWhatsapp: boolean;
  acessibilidade: boolean;
};

export type Sessao = { papel: Papel; cliente: Cliente; convidado: boolean };

/** Endereços de exemplo: o cadastro escolhe o bairro e ganha a coordenada. */
export const BAIRROS: { bairro: string; logradouro: string; cep: string; lon: number; lat: number; linhas: string[] }[] = [
  { bairro: 'Botafogo', logradouro: 'Rua Voluntários da Pátria', cep: '22270-010', lon: -43.1869, lat: -22.9523, linhas: ['483', '557'] },
  { bairro: 'Copacabana', logradouro: 'Rua Siqueira Campos', cep: '22031-072', lon: -43.1861, lat: -22.9686, linhas: ['557', '483'] },
  { bairro: 'Tijuca', logradouro: 'Rua Conde de Bonfim', cep: '20520-054', lon: -43.2325, lat: -22.9246, linhas: ['629'] },
  { bairro: 'Penha', logradouro: 'Rua dos Romeiros', cep: '21070-000', lon: -43.2812, lat: -22.8404, linhas: ['483', '629'] },
  { bairro: 'Rio das Pedras', logradouro: 'Estrada de Jacarepaguá', cep: '22753-033', lon: -43.3368, lat: -22.9737, linhas: ['557', '863'] },
  { bairro: 'Barra da Tijuca', logradouro: 'Avenida das Américas', cep: '22640-100', lon: -43.3654, lat: -23.0004, linhas: ['863'] },
  { bairro: 'Campo Grande', logradouro: 'Rua Coronel Agostinho', cep: '23050-360', lon: -43.5593, lat: -22.9027, linhas: ['867'] },
];

export const CLIENTE_EXEMPLO: Cliente = {
  nome: 'Marina Souza Carvalho',
  cpf: '123.456.789-09',
  celular: '(21) 99876-5432',
  email: 'marina.carvalho@exemplo.com.br',
  cep: BAIRROS[0].cep,
  logradouro: BAIRROS[0].logradouro,
  numero: '190',
  complemento: 'Apto 402',
  bairro: BAIRROS[0].bairro,
  lon: BAIRROS[0].lon,
  lat: BAIRROS[0].lat,
  linhas: ['483', '557'],
  horarioIda: '07:30',
  horarioVolta: '18:15',
  alertasWhatsapp: true,
  acessibilidade: false,
};

const CHAVE = 'rio.mobilidade.sessao';

export function lerSessao(): Sessao | null {
  try {
    const bruto = localStorage.getItem(CHAVE);
    return bruto ? (JSON.parse(bruto) as Sessao) : null;
  } catch {
    return null;
  }
}

export function gravarSessao(s: Sessao) {
  localStorage.setItem(CHAVE, JSON.stringify(s));
}

export function sair() {
  localStorage.removeItem(CHAVE);
}
