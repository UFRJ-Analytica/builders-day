// Cliente da API do map-sdk (Rust). Tudo vem de /api, mesma origem.

export type Indicadores = {
  veiculos: number;
  vel_media: number;
  parado: number;
  intervalo_min: number | null;
  comboios: number;
  buracos: number;
  maior_intervalo_min: number | null;
};

export type LinhaResumo = {
  servico: string;
  nome: string;
  cor: string;
  cor_texto: string;
  consorcio: string;
  modo: string;
  destaque: boolean;
  ind: Indicadores;
  km: number | null;
  pontos: number | null;
};

export type Ponto = { id: string; nome: string; seq: number; lon: number; lat: number };

export type Tracado = {
  shape_id: string;
  direcao: number;
  destino: string;
  km: number;
  coords: [number, number][];
  pontos: Ponto[];
};

export type Linha = Omit<LinhaResumo, 'km' | 'pontos'> & { tracados: Tracado[] };

export type Meta = { t0: number; t1: number; dia: string; linhas: number; veiculos: number; destaques: string[] };

export type Chegada = { ponto: string; t: number; veiculo: string; shape_id: string };

export type TipoEvento = 'comboio' | 'buraco' | 'desvio' | 'atraso' | 'viagem_nao_saiu';

export type Evento = {
  tipo: TipoEvento;
  servico: string;
  destino: string;
  ponto: string;
  ponto_nome: string;
  lon: number;
  lat: number;
  t: number;
  intervalo_min: number;
  mediana_min: number;
};

export type DecisaoHumana = 'aceitou' | 'rejeitou' | 'ajustou';

export type ItemTriagem = {
  id_evento: string;
  detectado_em: string;
  tipo: TipoEvento;
  servico: string;
  destino: string;
  stop_id: string;
  ponto_nome: string;
  lon: number;
  lat: number;
  t: number;
  descricao: string;
  evidencia: string;
  confianca_detector: number;
  avaliado_em: string;
  modelo_triagem: string;
  confianca_triagem: number;
  recomendacao: 'avisar' | 'nao_avisar';
  texto_sugerido: string;
  justificativa: string;
  decisao_humana: DecisaoHumana | null;
  operador: string;
  decidido_em: string;
  texto_final: string;
  homologado_para_aviso: boolean;
  origem_deteccao?: 'ao_vivo' | 'historico' | 'simulado';
};

export type StatusMonitoramento = {
  ativo: boolean;
  ciclos_executados: number;
  ultimo_ciclo_em: string | null;
  detectados_ao_vivo: number;
};

export type MetricasTriagem = {
  total: number;
  pendentes: number;
  decididos: number;
  aceitos: number;
  ajustados: number;
  rejeitados: number;
  homologados_avisar: number;
  detectados_ao_vivo?: number;
  taxa_concordancia_pct: number | null;
  meta_concordancia_pct: number;
};

export type RespostaTriagem = {
  metricas: MetricasTriagem;
  monitoramento?: StatusMonitoramento;
  itens: ItemTriagem[];
};

type VeiculoBruto = { id: string; s: string; d: number[] };

/** A trilha de um veículo, já decodificada. `t` em segundos desde `t0`. */
export type Trilha = {
  id: string;
  servico: string;
  t: Float32Array;
  lon: Float64Array;
  lat: Float64Array;
  v: Int16Array;
};

export type Posicao = { lon: number; lat: number; v: number; rumo: number };

const cache = new Map<string, Promise<unknown>>();

function get<T>(caminho: string): Promise<T> {
  let p = cache.get(caminho) as Promise<T> | undefined;
  if (!p) {
    p = fetch(`/api${caminho}`).then((r) => {
      if (!r.ok) throw new Error(`${caminho}: HTTP ${r.status}`);
      if (!(r.headers.get('content-type') ?? '').includes('json')) {
        throw new Error('o servidor do mapa (backend/map-sdk) não respondeu. Ele está rodando na porta 8080?');
      }
      return r.json() as Promise<T>;
    });
    p.catch(() => cache.delete(caminho));
    cache.set(caminho, p);
  }
  return p;
}

function decodificar(lista: VeiculoBruto[]): Trilha[] {
  return lista.map(({ id, s, d }) => {
    const n = d.length / 4;
    const t = new Float32Array(n);
    const lon = new Float64Array(n);
    const lat = new Float64Array(n);
    const v = new Int16Array(n);
    let at = 0, ax = 0, ay = 0;
    for (let i = 0; i < n; i++) {
      at += d[i * 4];
      ax += d[i * 4 + 1];
      ay += d[i * 4 + 2];
      t[i] = at;
      lon[i] = ax / 1e5;
      lat[i] = ay / 1e5;
      v[i] = d[i * 4 + 3];
    }
    return { id, servico: s, t, lon, lat, v };
  });
}

/** Ônibus ao vivo (GPS da SMTR via backend). `t` em segundos epoch. */
export type Vivo = { id: string; servico: string; lon: number; lat: number; v: number; rumo: number; t: number };
export type ChegadaVivo = { servico: string; veiculo: string; chegada: number; em_s: number };
export type Perna = {
  linha: string; nome: string; sentido: string; shape_id: string;
  embarque_ponto: string; embarque_stop_id: string; embarque_lat: number; embarque_lon: number;
  desembarque_ponto: string; desembarque_stop_id: string; desembarque_lat: number; desembarque_lon: number;
  paradas: number; caminhada_ate_ponto_min: number; coords: [number, number][];
  proximos_onibus: { veiculo: string; chegada: number; em_min: number }[];
  intervalo_programado_min: number | null; origem_da_espera: 'ao_vivo' | 'programado' | 'sem_servico';
  embarque_previsto: number; chegada_prevista: number;
};
export type Opcao = { pernas: Perna[]; baldeacoes: number; caminhada_final_min: number; chegada_destino: number; duracao_min: number; precisao: string };
export type Planejamento = { instante: number; opcoes: Opcao[]; aviso?: string };
export type Lugar = { nome: string; lat: number; lon: number };

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

export const aoVivo = {
  veiculos: (linhas?: string[]) =>
    getJson<{ instante: number; veiculos: Vivo[] }>(`/api/aovivo/veiculos${linhas ? `?linhas=${encodeURIComponent(linhas.join(','))}` : ''}`),
  chegadas: (stopId: string, linhas?: string[]) =>
    getJson<{ instante: number; chegadas: ChegadaVivo[] }>(`/api/aovivo/ponto/${encodeURIComponent(stopId)}${linhas?.length ? `?linhas=${encodeURIComponent(linhas.join(','))}` : ''}`),
  rotas: (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
    getJson<Planejamento>(`/api/rotas?lat_a=${a.lat}&lon_a=${a.lon}&lat_b=${b.lat}&lon_b=${b.lon}`),
  geocodificar: (endereco: string) => getJson<Lugar[]>(`/api/geocodificar?endereco=${encodeURIComponent(endereco)}`),
};

/** Epoch (s) → "14h32" no horário do Rio. */
export function horaRio(t: number): string {
  const s = Math.floor(t) - 3 * 3600;
  const hh = Math.floor(((s % 86400) + 86400) % 86400 / 3600);
  const mm = Math.floor((s % 3600) / 60);
  return `${String(hh).padStart(2, '0')}h${String(mm).padStart(2, '0')}`;
}

export const api = {
  meta: () => get<Meta>('/meta'),
  linhas: () => get<LinhaResumo[]>('/linhas'),
  rede: () => get<GeoJSON>('/rede.geojson'),
  linha: (servico: string) => get<Linha>(`/linhas/${encodeURIComponent(servico)}`),
  eventos: () => get<Evento[]>('/eventos'),
  chegadas: (servico: string) => get<Chegada[]>(`/linhas/${encodeURIComponent(servico)}/chegadas`).catch(() => [] as Chegada[]),
  frota: (() => {
    let p: Promise<Trilha[]> | undefined;
    return () => (p ??= get<VeiculoBruto[]>('/frota').then(decodificar));
  })(),
  /** Replay em resolução cheia; só existe para as linhas em destaque. */
  replay: (() => {
    const m = new Map<string, Promise<Trilha[] | null>>();
    return (servico: string) => {
      let p = m.get(servico);
      if (!p) {
        p = get<VeiculoBruto[]>(`/linhas/${encodeURIComponent(servico)}/replay`).then(decodificar).catch(() => null);
        m.set(servico, p);
      }
      return p;
    };
  })(),
  cadastrar: (cliente: unknown) =>
    fetch('/api/clientes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cliente) }).catch(() => undefined),
  salvarPerfilAgente: (uid: string, perfil: Record<string, unknown>) =>
    fetch(`/api/usuarios/${encodeURIComponent(uid)}/perfil`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(perfil),
    }).catch(() => undefined),
  triagem: async (): Promise<RespostaTriagem> => {
    const r = await fetch('/api/triagem', { cache: 'no-store' });
    if (!r.ok) throw new Error(`/triagem: HTTP ${r.status}`);
    return r.json() as Promise<RespostaTriagem>;
  },
  avaliarTriagem: async (idEvento: string): Promise<{ item: ItemTriagem; metricas: MetricasTriagem }> => {
    const r = await fetch(`/api/triagem/${encodeURIComponent(idEvento)}/avaliar`, { method: 'POST' });
    if (!r.ok) throw new Error(`Falha ao avaliar com IA (HTTP ${r.status})`);
    return r.json() as Promise<{ item: ItemTriagem; metricas: MetricasTriagem }>;
  },
  decidirTriagem: async (
    idEvento: string,
    body: { decisao_humana: DecisaoHumana; operador: string; papel: 'gestor' | 'cliente'; texto_final?: string },
  ): Promise<{ item: ItemTriagem; metricas: MetricasTriagem }> => {
    const r = await fetch(`/api/triagem/${encodeURIComponent(idEvento)}/decidir`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`Falha ao registrar decisão (HTTP ${r.status})`);
    return r.json() as Promise<{ item: ItemTriagem; metricas: MetricasTriagem }>;
  },
  simularEvento: async (body?: { tipo?: TipoEvento; servico?: string; destino?: string; ponto_nome?: string }): Promise<{ item: ItemTriagem; metricas: MetricasTriagem }> => {
    const r = await fetch('/api/triagem/simular', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    if (!r.ok) throw new Error(`Falha ao simular evento (HTTP ${r.status})`);
    return r.json() as Promise<{ item: ItemTriagem; metricas: MetricasTriagem }>;
  },
};

export type GeoJSON = {
  type: 'FeatureCollection';
  features: { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }[];
};

/** Maior buraco entre dois registros para ainda interpolar a posição. */
const LACUNA_MAX_S = 240;

/** Onde o veículo está no instante `t` (segundos desde t0), ou null se fora de operação. */
export function posicaoEm(tr: Trilha, t: number): Posicao | null {
  const n = tr.t.length;
  if (n === 0 || t < tr.t[0] || t > tr.t[n - 1]) return null;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (tr.t[mid] <= t) lo = mid;
    else hi = mid;
  }
  const dt = tr.t[hi] - tr.t[lo];
  if (dt > LACUNA_MAX_S) return null;
  const f = dt > 0 ? (t - tr.t[lo]) / dt : 0;
  const lon = tr.lon[lo] + (tr.lon[hi] - tr.lon[lo]) * f;
  const lat = tr.lat[lo] + (tr.lat[hi] - tr.lat[lo]) * f;
  const rumo = (Math.atan2((tr.lon[hi] - tr.lon[lo]) * 0.921, tr.lat[hi] - tr.lat[lo]) * 180) / Math.PI;
  return { lon, lat, v: tr.v[lo], rumo };
}

/** Segundos desde t0 → "10h32" no horário do Rio (UTC−3). */
export function hora(meta: Meta, t: number, comSegundos = false): string {
  const s = meta.t0 + Math.floor(t) - 3 * 3600;
  const hh = Math.floor((s % 86400) / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const base = `${String(hh).padStart(2, '0')}h${String(mm).padStart(2, '0')}`;
  return comSegundos ? `${base}:${String(s % 60).padStart(2, '0')}` : base;
}
