import type { EstiloId } from './controller';
import type { Sessao } from '../session';

export type Camadas = {
  rede: boolean;
  frota: boolean;
  linhas: boolean;
  onibus: boolean;
  pontos: boolean;
  casa: boolean;
};

export type Kpis = {
  frota: boolean;
  ativos: boolean;
  velocidade: boolean;
  proximo: boolean;
  intervalo: boolean;
  eventos: boolean;
};

export type Visao = '2d' | '3d' | 'globo';

export type EstadoMapa = {
  estilo: EstiloId;
  visao: Visao;
  girar: boolean;
  camadas: Camadas;
  corFrota: 'linha' | 'velocidade';
  kpis: Kpis;
  linhas: string[];
  /** Fator de aceleração do replay. */
  vel: number;
  tocando: boolean;
};

export function estadoInicial(s: Sessao): EstadoMapa {
  const gestor = s.papel === 'gestor';
  return {
    estilo: gestor ? 'escuro' : 'ruas',
    visao: '2d',
    girar: false,
    camadas: { rede: gestor, frota: gestor, linhas: true, onibus: true, pontos: !gestor, casa: !gestor },
    corFrota: gestor ? 'velocidade' : 'linha',
    kpis: { frota: gestor, ativos: true, velocidade: true, proximo: !gestor, intervalo: true, eventos: true },
    linhas: gestor ? ['483', '557', '629', '863', '867'] : s.cliente.linhas,
    vel: 10,
    tocando: true,
  };
}

/** O que as outras páginas (Rotas, Eventos) pedem ao mapa. */
export type AcoesMapa = {
  focarLinha(servico: string): void;
  irPara(lon: number, lat: number, zoom: number, t?: number): void;
};
