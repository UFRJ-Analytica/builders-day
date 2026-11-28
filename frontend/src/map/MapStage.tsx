import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { BusFront, Crosshair, Footprints, Home, Loader2, MapPin, Minus, Navigation, Plus, Route as RouteIcon, Search, X } from 'lucide-react';
import { aoVivo, api, horaRio, type ChegadaVivo, type Evento, type GeoJSON, type Linha, type LinhaResumo, type Lugar, type Meta, type Planejamento, type Ponto, type Vivo } from '../api';
import { ESTILOS, MapController, RIO, projetar, type Camera } from './controller';
import type { AcoesMapa, EstadoMapa } from './estado';
import type { Sessao } from '../session';
import { Selo } from '../components/RioChrome';

type Alvo =
  | { tipo: 'onibus'; id: string; servico: string; lon: number; lat: number; v: number; rumo: number }
  | { tipo: 'ponto'; id: string; nome: string; servicos: string[]; lon: number; lat: number };

type Quadro = { agora: number; ativosSel: number; velSel: number | null; ativosFrota: number; velFrota: number | null };

/** Posição animada: o ônibus desliza da posição anterior para a nova entre duas consultas. */
type Movel = { v: Vivo; de: [number, number]; para: [number, number]; desde: number };

type Rota = {
  origemTexto: string;
  destinoTexto: string;
  origem: Lugar | null;
  destino: Lugar | null;
  plano: Planejamento | null;
  escolhida: number;
  carregando: boolean;
  erro: string | null;
};

const SEL_MS = 15_000; // consulta das linhas escolhidas
const FROTA_MS = 30_000; // consulta da frota inteira
const COR_PARADO = '#D93A2B';
const COR_LENTO = '#E5A100';
const COR_FLUINDO = '#0BB975';
const COR_SEM_DADO = '#85868C';
const COR_PE = '#5B6270';
const MINHA_LOCAL = 'Minha localização';
/** Cores dos trechos de ônibus da rota (1º, 2º...), fortes nos estilos claro e escuro. */
const COR_TRECHOS = ['#12BBEF', '#F29F05'];

const corVelocidade = (v: number) => (v < 0 ? COR_SEM_DADO : v === 0 ? COR_PARADO : v < 15 ? COR_LENTO : COR_FLUINDO);

/** Cor de uma linha da rede pela velocidade média dos seus veículos (indicador do GTFS/histórico). */
const corLinhaVel = (veiculos: number, vel: number) => (!veiculos ? COR_SEM_DADO : vel < 20 ? COR_PARADO : vel < 26 ? COR_LENTO : COR_FLUINDO);

function dist2(a: [number, number], x: number, y: number) {
  return (a[0] - x) ** 2 + (a[1] - y) ** 2;
}

/** Centro e zoom que enquadram uma caixa lon/lat numa área de `w`×`h` px. */
function enquadrar(coords: [number, number][], w: number, h: number): { lon: number; lat: number; zoom: number } {
  let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
  for (const [x, y] of coords) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const mx = (lon: number) => ((lon + 180) / 360) * 512;
  const my = (lat: number) => ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * 512;
  const dx = Math.max(mx(x1) - mx(x0), 1e-6);
  const dy = Math.max(my(y0) - my(y1), 1e-6);
  const zoom = Math.min(16, Math.log2(Math.min((w * 0.7) / dx, (h * 0.6) / dy)));
  return { lon: (x0 + x1) / 2, lat: (y0 + y1) / 2, zoom };
}

/** Atualiza o mapa de móveis com uma nova leitura do GPS, guardando de onde cada ônibus parte. */
function atualizarMoveis(m: Map<string, Movel>, lista: Vivo[], agora: number) {
  const vistos = new Set<string>();
  for (const v of lista) {
    vistos.add(v.id);
    const a = m.get(v.id);
    const pos = posMovel(a, agora);
    m.set(v.id, { v, de: pos ?? [v.lon, v.lat], para: [v.lon, v.lat], desde: agora });
  }
  for (const id of [...m.keys()]) if (!vistos.has(id)) m.delete(id);
}

function posMovel(a: Movel | undefined, agora: number, dur = SEL_MS): [number, number] | null {
  if (!a) return null;
  const f = Math.min(1, (agora - a.desde) / dur);
  return [a.de[0] + (a.para[0] - a.de[0]) * f, a.de[1] + (a.para[1] - a.de[1]) * f];
}

/** Escala do ônibus 3D pelo zoom: menor de longe, tamanho cheio de perto. */
const escalaOnibus = (zoom: number) => (zoom >= 16 ? 1.35 : zoom >= 15 ? 1.1 : zoom >= 13.5 ? 0.85 : zoom >= 12 ? 0.7 : zoom >= 10.5 ? 0.55 : 0.42);

/** Ônibus visto de cima (SVG), com a frente para a direita (+x); a carroceria usa a cor da linha (--cor). */
const ONIBUS_HTML = `<div class="bus3d__caixa"><i class="bus3d__lado bus3d__lado--a"></i><i class="bus3d__lado bus3d__lado--b"></i><i class="bus3d__ponta bus3d__ponta--frente"></i><i class="bus3d__ponta bus3d__ponta--tras"></i><svg class="bus3d__svg" viewBox="0 0 120 48" width="40" height="16" aria-hidden="true">
<line x1="97" y1="7" x2="100" y2="1" stroke="#1d232b" stroke-width="2.4" stroke-linecap="round"/>
<line x1="97" y1="41" x2="100" y2="47" stroke="#1d232b" stroke-width="2.4" stroke-linecap="round"/>
<rect class="bus3d__corpo" x="3" y="5" width="113" height="38" rx="8"/>
<rect x="3" y="5" width="113" height="38" rx="8" fill="url(#bus3d-brilho)"/>
<rect x="93" y="9" width="13" height="30" rx="4" fill="#2c3a46"/>
<rect x="95" y="11" width="4" height="26" rx="2" fill="#ffffff" opacity=".18"/>
<g fill="#2c3a46"><rect x="12" y="6.5" width="16" height="3" rx="1"/><rect x="31" y="6.5" width="16" height="3" rx="1"/><rect x="50" y="6.5" width="16" height="3" rx="1"/><rect x="69" y="6.5" width="16" height="3" rx="1"/>
<rect x="12" y="38.5" width="16" height="3" rx="1"/><rect x="31" y="38.5" width="16" height="3" rx="1"/><rect x="50" y="38.5" width="16" height="3" rx="1"/><rect x="69" y="38.5" width="16" height="3" rx="1"/></g>
<g fill="#3a4855" stroke="#1d232b" stroke-width=".8"><rect x="18" y="18" width="15" height="12" rx="2"/><rect x="43" y="18" width="15" height="12" rx="2"/><rect x="68" y="18" width="15" height="12" rx="2"/></g>
<g fill="#ffffff" opacity=".22"><rect x="20" y="19.5" width="5" height="9" rx="1"/><rect x="45" y="19.5" width="5" height="9" rx="1"/><rect x="70" y="19.5" width="5" height="9" rx="1"/></g>
<defs><linearGradient id="bus3d-brilho" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".18"/></linearGradient></defs>
</svg></div>`;

/** Rumo (graus) do deslocamento entre duas posições, ou null se ficou parado. */
function rumoEntre(de: [number, number], para: [number, number]): number | null {
  const e = (para[0] - de[0]) * Math.cos((para[1] * Math.PI) / 180), n = para[1] - de[1];
  if (Math.hypot(e, n) < 2e-5) return null;
  return (Math.atan2(e, n) * 180) / Math.PI;
}

const minutos = (s: number) => (s < 60 ? 'agora' : `${Math.round(s / 60)} min`);

export function MapStage({
  sessao,
  meta: _meta,
  resumo,
  eventos: _eventos,
  estado,
  setEstado,
  acoes,
  visivel,
}: {
  sessao: Sessao;
  meta: Meta;
  resumo: LinhaResumo[];
  eventos: Evento[];
  estado: EstadoMapa;
  setEstado: (f: (e: EstadoMapa) => EstadoMapa) => void;
  acoes: MutableRefObject<AcoesMapa | null>;
  visivel: boolean;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const ctl = useRef<MapController | null>(null);
  const [pronto, setPronto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const [rede, setRede] = useState<GeoJSON | null>(null);
  const [alvo, setAlvo] = useState<Alvo | null>(null);
  const [seguindo, setSeguindo] = useState<string | null>(null);
  const [quadro, setQuadro] = useState<Quadro>({ agora: Date.now() / 1000, ativosSel: 0, velSel: null, ativosFrota: 0, velFrota: null });
  const [chegadasAlvo, setChegadasAlvo] = useState<ChegadaVivo[] | null>(null);
  const [gpsAt, setGpsAt] = useState<number | null>(null);
  const [rota, setRota] = useState<Rota>({ origemTexto: MINHA_LOCAL, destinoTexto: '', origem: null, destino: null, plano: null, escolhida: 0, carregando: false, erro: null });

  const linhasGtfs = useRef(new Map<string, Linha>());
  const sel = useRef(new Map<string, Movel>());
  const frota = useRef(new Map<string, Movel>());
  const estadoRef = useRef(estado);
  estadoRef.current = estado;
  const alvoRef = useRef(alvo);
  alvoRef.current = alvo;
  const seguindoRef = useRef(seguindo);
  seguindoRef.current = seguindo;
  /** O que está desenhado e pode ser clicado, do último quadro. */
  const clicaveis = useRef<{ onibus: Alvo[]; frota: Alvo[]; pontos: Alvo[] }>({ onibus: [], frota: [], pontos: [] });

  const cores = useMemo(() => new Map(resumo.map((l) => [l.servico, l])), [resumo]);
  const escuro = ESTILOS.find((e) => e.id === estado.estilo)?.escuro ?? false;
  const escuroRef = useRef(escuro);
  escuroRef.current = escuro;
  const casa = sessao.papel === 'cliente' ? { lon: sessao.cliente.lon, lat: sessao.cliente.lat } : null;
  const modoRota = estado.modo === 'rota';
  const opcao = modoRota ? rota.plano?.opcoes[rota.escolhida] ?? null : null;

  /** Linhas cujos ônibus aparecem: as escolhidas, ou as da rota no modo Rota. */
  const linhasVisiveis = useMemo(
    () => (modoRota ? [...new Set(opcao?.pernas.map((p) => p.linha) ?? [])] : estado.linhas),
    [modoRota, opcao, estado.linhas],
  );
  const linhasVisiveisRef = useRef(linhasVisiveis);
  linhasVisiveisRef.current = linhasVisiveis;

  // ---- o motor ficou pronto -------------------------------------------------
  useEffect(() => {
    const aoPronto = () => {
      const w = iframe.current?.contentWindow;
      if (!w || ctl.current) return;
      ctl.current = new MapController(w);
      setPronto(true);
      if (!casa) {
        chegou.current = true;
        ctl.current.flyTo(RIO.lon, RIO.lat, RIO.zoom, 3200);
      }
    };
    const ouvir = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.data?.origem !== 'rio-map') return;
      if (e.data.tipo === 'pronto') aoPronto();
      else if (e.data.tipo === 'erro' && !ctl.current) setErro(String(e.data.mensagem));
      else if (e.data.tipo === 'clique') clicar(e.data.x, e.data.y);
      else if (e.data.tipo === 'hover') pairar(e.data.x, e.data.y);
    };
    addEventListener('message', ouvir);
    const w = iframe.current?.contentWindow as (Window & { gpuiMap?: { map_camera_json(): string } }) | null | undefined;
    try {
      if (w?.gpuiMap && w.gpuiMap.map_camera_json() !== 'null') aoPronto();
    } catch {
      /* ainda carregando */
    }
    return () => removeEventListener('message', ouvir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- dados estáticos (traçados do GTFS) -------------------------------------
  useEffect(() => {
    if (estado.camadas.rede && !rede) api.rede().then(setRede).catch(() => undefined);
  }, [estado.camadas.rede, rede]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      await Promise.all(
        estado.linhas.map(async (s) => {
          if (!linhasGtfs.current.has(s)) linhasGtfs.current.set(s, await api.linha(s));
        }),
      );
      if (vivo) setVersao((v) => v + 1);
    })().catch((e) => console.warn('linhas:', e));
    return () => {
      vivo = false;
    };
  }, [estado.linhas]);

  // ---- GPS ao vivo: linhas visíveis a cada 15 s, frota a cada 30 s ------------
  const chaveLinhas = linhasVisiveis.join(',');
  useEffect(() => {
    // Linha desmarcada: seus ônibus saem do mapa na hora, sem esperar a próxima leitura do GPS.
    const manter = new Set(linhasVisiveisRef.current);
    for (const [id, m] of sel.current) if (!manter.has(m.v.servico)) sel.current.delete(id);
    let vivo = true;
    const ler = async () => {
      const linhas = linhasVisiveisRef.current;
      if (!linhas.length) {
        sel.current.clear();
        return;
      }
      try {
        const r = await aoVivo.veiculos(linhas);
        if (!vivo) return;
        atualizarMoveis(sel.current, r.veiculos, performance.now());
        setGpsAt(r.instante);
      } catch (e) {
        console.warn('ao vivo:', e);
      }
    };
    ler();
    const id = setInterval(ler, SEL_MS);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [chaveLinhas]);

  useEffect(() => {
    if (!estado.camadas.frota) {
      frota.current.clear();
      return;
    }
    let vivo = true;
    const ler = async () => {
      try {
        const r = await aoVivo.veiculos();
        if (vivo) atualizarMoveis(frota.current, r.veiculos, performance.now());
      } catch (e) {
        console.warn('frota ao vivo:', e);
      }
    };
    ler();
    const id = setInterval(ler, FROTA_MS);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [estado.camadas.frota]);

  // Cliente: a chegada enquadra as linhas dele (e a casa) assim que carregam.
  const chegou = useRef(false);
  useEffect(() => {
    const c = ctl.current;
    if (!pronto || !c || chegou.current) return;
    const coords = estado.linhas.flatMap((s) => linhasGtfs.current.get(s)?.tracados.flatMap((t) => t.coords) ?? []);
    if (estado.linhas.length && !estado.linhas.every((s) => linhasGtfs.current.has(s))) return;
    chegou.current = true;
    if (casa) coords.push([casa.lon, casa.lat]);
    if (coords.length < 2) {
      c.flyTo(RIO.lon, RIO.lat, RIO.zoom, 3200);
      return;
    }
    const [w, h] = c.tamanho();
    const alvoCam = enquadrar(coords, w, h);
    c.flyTo(alvoCam.lon, alvoCam.lat, alvoCam.zoom, 3200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, versao]);

  /** O ponto das linhas escolhidas mais perto de casa (até ~1,2 km). */
  const meuPonto = useMemo(() => {
    if (!casa) return null;
    let melhor: { p: Ponto; servico: string; d: number } | null = null;
    for (const s of estado.linhas) {
      for (const tr of linhasGtfs.current.get(s)?.tracados ?? []) {
        for (const p of tr.pontos) {
          const d = Math.hypot((p.lon - casa.lon) * 0.921, p.lat - casa.lat) * 111_000;
          if (d < 1200 && (!melhor || d < melhor.d)) melhor = { p, servico: s, d };
        }
      }
    }
    return melhor;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versao, estado.linhas, casa?.lon, casa?.lat]);

  // Próximo ônibus no meu ponto: previsão do modelo sobre o GPS ao vivo.
  const [proximoMeuPonto, setProximoMeuPonto] = useState<ChegadaVivo | null>(null);
  useEffect(() => {
    if (!meuPonto || modoRota) return;
    let vivo = true;
    const ler = () => aoVivo.chegadas(meuPonto.p.id, estado.linhas).then((r) => vivo && setProximoMeuPonto(r.chegadas[0] ?? null)).catch(() => undefined);
    ler();
    const id = setInterval(ler, 30_000);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [meuPonto, modoRota, estado.linhas]);

  // ---- camadas estáticas ----------------------------------------------------
  useEffect(() => {
    const c = ctl.current;
    if (!pronto || !c) return;
    const { camadas, linhas } = estado;
    for (const n of ['rede', 'sel-borda', 'sel', 'rota-pe', 'rota-borda', 'rota', 'pontos-borda', 'pontos']) c.remover(n);

    if (camadas.rede && rede && !modoRota) {
      c.linhas(
        'rede',
        rede.features
          .filter((f) => modoRota || !(camadas.linhas && linhas.includes(String(f.properties.servico))))
          .map((f) => ({
            ...f,
            properties: {
              servico: f.properties.servico,
              'line-color': estado.corFrota === 'velocidade' ? corLinhaVel(Number(f.properties.veiculos), Number(f.properties.vel)) : f.properties.cor,
              'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.9, 13, 2, 16, 4],
              'line-opacity': escuro ? 0.75 : 0.55,
            },
          })),
      );
    }

    const vistos = new Map<string, Alvo & { tipo: 'ponto' }>();
    if (modoRota) {
      // A rota escolhida: trechos de ônibus na cor da linha e caminhadas em cinza.
      if (opcao && rota.origem && rota.destino) {
        const largura = (a: number, b: number, d: number) => ['interpolate', ['linear'], ['zoom'], 9, a, 13, b, 17, d];
        const pe: [number, number][][] = [];
        let de: [number, number] = [rota.origem.lon, rota.origem.lat];
        for (const p of opcao.pernas) {
          pe.push([de, [p.embarque_lon, p.embarque_lat]]);
          de = [p.desembarque_lon, p.desembarque_lat];
        }
        pe.push([de, [rota.destino.lon, rota.destino.lat]]);
        c.linhas('rota-pe', pe.map((coords) => ({ type: 'Feature', properties: { 'line-color': COR_PE, 'line-width': largura(1.5, 3, 5), 'line-opacity': 0.85 }, geometry: { type: 'LineString', coordinates: coords } })));
        c.linhas('rota-borda', opcao.pernas.map((p) => ({ type: 'Feature', properties: { 'line-color': escuro ? '#0b1220' : '#ffffff', 'line-width': largura(5, 9, 15) }, geometry: { type: 'LineString', coordinates: p.coords } })));
        c.linhas('rota', opcao.pernas.map((p, i) => ({ type: 'Feature', properties: { servico: p.linha, 'line-color': COR_TRECHOS[i % COR_TRECHOS.length], 'line-width': largura(3, 6, 10) }, geometry: { type: 'LineString', coordinates: p.coords } })));
        for (const p of opcao.pernas) {
          vistos.set(p.embarque_stop_id, { tipo: 'ponto', id: p.embarque_stop_id, nome: p.embarque_ponto, servicos: [p.linha], lon: p.embarque_lon, lat: p.embarque_lat });
          vistos.set(p.desembarque_stop_id, { tipo: 'ponto', id: p.desembarque_stop_id, nome: p.desembarque_ponto, servicos: [p.linha], lon: p.desembarque_lon, lat: p.desembarque_lat });
        }
      }
    } else {
      const tracados = linhas.flatMap((s) => {
        const l = linhasGtfs.current.get(s);
        return l ? l.tracados.map((t) => ({ l, t })) : [];
      });
      if (camadas.linhas && tracados.length) {
        const feature = (cor: string, largura: number[]) => ({ l, t }: (typeof tracados)[number]) => ({
          type: 'Feature',
          properties: {
            servico: l.servico,
            'line-color': cor || l.cor,
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, largura[0], 13, largura[1], 17, largura[2]],
          },
          geometry: { type: 'LineString', coordinates: t.coords },
        });
        c.linhas('sel-borda', tracados.map(feature(escuro ? '#0b1220' : '#ffffff', [4.5, 8, 14])));
        c.linhas('sel', tracados.map(feature('', [2.5, 5, 9])));
      }
      if (camadas.pontos) {
        for (const { l, t } of tracados) {
          for (const p of t.pontos) {
            const a = vistos.get(p.id);
            if (a) {
              if (!a.servicos.includes(l.servico)) a.servicos.push(l.servico);
            } else vistos.set(p.id, { tipo: 'ponto', id: p.id, nome: p.nome, servicos: [l.servico], lon: p.lon, lat: p.lat });
          }
        }
      }
    }
    const pontos = [...vistos.values()];
    clicaveis.current.pontos = pontos;
    const csv = pontos.map((p) => `${p.lon},${p.lat}`);
    c.pontos('pontos-borda', 'lon,lat', csv, { 'circle-color': escuro ? '#ffffff' : '#13335a', 'circle-radius': modoRota ? 6 : 4.2 });
    c.pontos('pontos', 'lon,lat', csv, { 'circle-color': escuro ? '#13335a' : '#ffffff', 'circle-radius': modoRota ? 3.8 : 2.6 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, versao, rede, escuro, estado.camadas.rede, estado.camadas.linhas, estado.camadas.pontos, estado.corFrota, estado.linhas, modoRota, opcao, rota.origem, rota.destino]);

  // Marcadores com rótulo.
  useEffect(() => {
    const c = ctl.current;
    if (!pronto || !c) return;
    const m: Parameters<MapController['marcadores']>[0] = [];
    if (modoRota) {
      if (rota.origem) m.push({ lon: rota.origem.lon, lat: rota.origem.lat, label: 'Origem', kind: 'address' });
      if (rota.destino) m.push({ lon: rota.destino.lon, lat: rota.destino.lat, label: 'Destino', kind: 'address' });
      if (opcao) m.push({ lon: opcao.pernas[0].embarque_lon, lat: opcao.pernas[0].embarque_lat, label: `Embarque · ${opcao.pernas[0].embarque_ponto}`, kind: 'arrival' });
    } else {
      if (estado.camadas.casa && casa) m.push({ lon: casa.lon, lat: casa.lat, label: 'Minha casa', kind: 'address' });
      if (alvo?.tipo === 'ponto') m.push({ lon: alvo.lon, lat: alvo.lat, label: alvo.nome, kind: 'arrival' });
      else if (meuPonto && estado.camadas.casa) m.push({ lon: meuPonto.p.lon, lat: meuPonto.p.lat, label: `Meu ponto · ${meuPonto.p.nome}`, kind: 'arrival' });
    }
    c.marcadores(m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, estado.camadas.casa, casa?.lon, casa?.lat, sessao.cliente, alvo, meuPonto, modoRota, opcao, rota.origem, rota.destino]);

  // ---- estilo e câmera ------------------------------------------------------
  const primeiroEstilo = useRef(true);
  useEffect(() => {
    if (!pronto) return;
    const url = ESTILOS.find((e) => e.id === estado.estilo)!.url;
    if (primeiroEstilo.current && estado.estilo === 'ruas') {
      primeiroEstilo.current = false;
      return;
    }
    primeiroEstilo.current = false;
    ctl.current?.estilo(url).catch((e) => console.warn('estilo:', e));
  }, [pronto, estado.estilo]);

  const primeiraVisao = useRef(true);
  useEffect(() => {
    const c = ctl.current;
    if (!pronto || !c) return;
    if (primeiraVisao.current) {
      primeiraVisao.current = false;
      if (estado.visao === '2d') return;
    }
    const cam = c.camera();
    if (estado.visao === '2d') c.easeTo({ lon: cam.lon, lat: cam.lat, zoom: Math.max(cam.zoom, 9.5), pitch: 0, bearing: 0 }, 900);
    else if (estado.visao === '3d') c.easeTo({ lon: cam.lon, lat: cam.lat, zoom: Math.max(cam.zoom, 12.8), pitch: 60, bearing: -24 }, 1300);
    else c.easeTo({ lon: -43.3, lat: -18, zoom: 2.1, pitch: 0, bearing: 0 }, 2200);
  }, [pronto, estado.visao]);

  // ---- ônibus 3D: elementos HTML com CSS 3D sobre o mapa, reposicionados a cada quadro ----
  const camadaOnibus = useRef<HTMLDivElement>(null);
  const elementosOnibus = useRef(new Map<string, HTMLDivElement>());
  const desenharOnibus3d = (c: MapController, e: EstadoMapa, agora: number) => {
    const camada = camadaOnibus.current;
    if (!camada) return;
    const els = elementosOnibus.current;
    const visiveis = new Set<string>();
    if (e.camadas.onibus || e.modo === 'rota') {
      const cam = c.camera();
      const [w, h] = c.tamanho();
      const esc = escalaOnibus(cam.zoom);
      const a = alvoRef.current;
      for (const m of sel.current.values()) {
        const p = posMovel(m, agora);
        if (!p) continue;
        const xy = projetar(cam, p[0], p[1], w, h);
        if (!xy || xy[0] < -60 || xy[1] < -60 || xy[0] > w + 60 || xy[1] > h + 60) continue;
        let el = els.get(m.v.id);
        if (!el) {
          el = document.createElement('div');
          el.className = 'bus3d';
          el.innerHTML = ONIBUS_HTML;
          camada.appendChild(el);
          els.set(m.v.id, el);
        }
        visiveis.add(m.v.id);
        const rumo = rumoEntre(m.de, m.para) ?? m.v.rumo;
        const rumoTela = rumo - cam.bearing;
        el.style.setProperty('--cor', cores.get(m.v.servico)?.cor ?? '#00508A');
        el.style.transform = `translate(${xy[0].toFixed(1)}px, ${xy[1].toFixed(1)}px) scale(${esc}) perspective(520px) rotateX(${cam.pitch.toFixed(1)}deg) rotateZ(${(rumoTela - 90).toFixed(1)}deg)`;
        el.style.zIndex = String(Math.round(xy[1]));
        el.classList.toggle('bus3d--alvo', a?.tipo === 'onibus' && a.id === m.v.id);
        el.classList.toggle('bus3d--plano', cam.pitch < 12);
        el.style.display = '';
      }
    }
    for (const [id, el] of els) {
      if (visiveis.has(id)) continue;
      if (!sel.current.has(id)) { el.remove(); els.delete(id); } else el.style.display = 'none';
    }
  };

  // ---- laço de desenho: ônibus deslizando entre as leituras do GPS -----------
  useEffect(() => {
    if (!pronto) return;
    let raf = 0;
    let anterior = performance.now();
    let ultOnibus = 0, ultFrota = 0, ultQuadro = 0;
    let rumoCam: number | null = null;
    let ativosFrota = 0;
    let velFrota: number | null = null;

    const passo = (agora: number) => {
      raf = requestAnimationFrame(passo);
      const c = ctl.current;
      const e = estadoRef.current;
      if (!c) return;
      const dt = Math.min(0.25, (agora - anterior) / 1000);
      anterior = agora;

      if (e.girar && !seguindoRef.current) {
        const cam = c.camera();
        c.jumpTo({ pitch: cam.pitch < 20 ? 55 : cam.pitch, bearing: cam.bearing + dt * 7 });
      }

      desenharOnibus3d(c, e, agora);

      if (agora - ultOnibus > 90) {
        ultOnibus = agora;
        const lista: (Alvo & { tipo: 'onibus' })[] = [];
        if (e.camadas.onibus || e.modo === 'rota') {
          for (const m of sel.current.values()) {
            const p = posMovel(m, agora);
            if (p) lista.push({ tipo: 'onibus', id: m.v.id, servico: m.v.servico, lon: p[0], lat: p[1], v: m.v.v, rumo: rumoEntre(m.de, m.para) ?? m.v.rumo });
          }
        }
        clicaveis.current.onibus = lista;
        const a = alvoRef.current;
        const escolhido = a?.tipo === 'onibus' ? lista.find((o) => o.id === a.id) : undefined;
        for (const n of ['realce', 'onibus-borda', 'onibus']) c.remover(n);
        if (escolhido) c.pontos('realce', 'lon,lat', [`${escolhido.lon},${escolhido.lat}`], { 'circle-color': '#12BBEF', 'circle-radius': 18 });
        const seg = seguindoRef.current;
        const sv = seg ? lista.find((o) => o.id === seg) : undefined;
        if (sv) {
          if (rumoCam === null) rumoCam = sv.rumo;
          if (sv.v > 2) {
            const d = ((sv.rumo - rumoCam + 540) % 360) - 180;
            rumoCam += d * 0.06;
          }
          c.easeTo({ lon: sv.lon, lat: sv.lat, zoom: 15.8, pitch: 60, bearing: rumoCam }, 260);
        } else rumoCam = null;
      }

      if (agora - ultFrota > 800) {
        ultFrota = agora;
        const lista: (Alvo & { tipo: 'onibus' })[] = [];
        if (e.camadas.frota && e.modo !== 'rota') {
          let soma = 0, movendo = 0;
          const fora = new Set(clicaveis.current.onibus.map((o) => o.id));
          for (const m of frota.current.values()) {
            const p = posMovel(m, agora, FROTA_MS);
            if (!p) continue;
            if (m.v.v > 0) { soma += m.v.v; movendo++; }
            if (!fora.has(m.v.id)) lista.push({ tipo: 'onibus', id: m.v.id, servico: m.v.servico, lon: p[0], lat: p[1], v: m.v.v, rumo: m.v.rumo });
          }
          ativosFrota = frota.current.size;
          velFrota = movendo ? soma / movendo : null;
        }
        clicaveis.current.frota = lista;
        c.pontos(
          'frota',
          'lon,lat,cor',
          lista.map((o) => `${o.lon.toFixed(5)},${o.lat.toFixed(5)},${e.corFrota === 'velocidade' ? corVelocidade(o.v) : cores.get(o.servico)?.cor ?? COR_SEM_DADO}`),
          { 'circle-color': ['get', 'cor'], 'circle-radius': 3 },
        );
      }

      if (agora - ultQuadro > 1000) {
        ultQuadro = agora;
        const on = clicaveis.current.onibus as (Alvo & { tipo: 'onibus' })[];
        const mov = on.filter((o) => o.v > 0);
        setQuadro({
          agora: Date.now() / 1000,
          ativosSel: on.length,
          velSel: mov.length ? mov.reduce((s, o) => s + o.v, 0) / mov.length : null,
          ativosFrota,
          velFrota,
        });
        const a = alvoRef.current;
        if (a?.tipo === 'onibus') {
          const novo = on.find((o) => o.id === a.id) ?? (clicaveis.current.frota as typeof on).find((o) => o.id === a.id);
          if (novo) setAlvo(novo);
        }
      }
    };
    raf = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(raf);
  }, [pronto, cores]);

  // ---- clique e hover -------------------------------------------------------
  const acharAlvo = (x: number, y: number): Alvo | null => {
    const c = ctl.current;
    if (!c) return null;
    const cam: Camera = c.camera();
    const [w, h] = c.tamanho();
    let melhor: Alvo | null = null;
    let melhorD = Infinity;
    const testar = (lista: Alvo[], raio: number) => {
      for (const a of lista) {
        const p = projetar(cam, a.lon, a.lat, w, h);
        if (!p) continue;
        const d = dist2(p, x, y);
        if (d < raio * raio && d < melhorD) { melhor = a; melhorD = d; }
      }
    };
    testar(clicaveis.current.onibus, 15);
    if (!melhor) testar(clicaveis.current.pontos, 11);
    if (!melhor) testar(clicaveis.current.frota, 9);
    return melhor;
  };
  const clicar = (x: number, y: number) => {
    const a = acharAlvo(x, y);
    setAlvo(a);
    if (!a || a.tipo !== 'onibus') setSeguindo(null);
  };
  const pairar = (x: number, y: number) => {
    const canvas = iframe.current?.contentDocument?.getElementById('map');
    if (canvas) canvas.style.cursor = x >= 0 && acharAlvo(x, y) ? 'pointer' : '';
  };

  // Ponto clicado: próximas chegadas previstas pelo modelo sobre o GPS ao vivo.
  useEffect(() => {
    if (alvo?.tipo !== 'ponto') {
      setChegadasAlvo(null);
      return;
    }
    let vivo = true;
    setChegadasAlvo(null);
    aoVivo.chegadas(alvo.id).then((r) => vivo && setChegadasAlvo(r.chegadas)).catch(() => vivo && setChegadasAlvo([]));
    return () => {
      vivo = false;
    };
  }, [alvo?.tipo === 'ponto' ? alvo.id : null]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- modo Rota --------------------------------------------------------------
  const resolverLugar = useCallback(async (texto: string, papel: 'origem' | 'destino'): Promise<Lugar> => {
    if (papel === 'origem' && texto.trim() === MINHA_LOCAL) {
      const pos = await new Promise<Lugar | null>((ok) => {
        if (!navigator.geolocation) return ok(null);
        navigator.geolocation.getCurrentPosition(
          (p) => ok({ nome: MINHA_LOCAL, lat: p.coords.latitude, lon: p.coords.longitude }),
          () => ok(null),
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
        );
      });
      if (pos) return pos;
      if (casa) return { nome: 'Minha casa', ...casa };
      throw new Error('Não foi possível obter sua localização. Digite o endereço de origem.');
    }
    const r = await aoVivo.geocodificar(texto);
    if (!r.length) throw new Error(`Endereço não encontrado: ${texto}`);
    return r[0];
  }, [casa?.lat, casa?.lon]); // eslint-disable-line react-hooks/exhaustive-deps

  const planejar = useCallback(async (enquadrarMapa = true) => {
    const r = rotaRef.current;
    if (!r.destinoTexto.trim()) return;
    setRota((x) => ({ ...x, carregando: true, erro: null }));
    try {
      const origem = r.origem && r.origem.nome === r.origemTexto ? r.origem : await resolverLugar(r.origemTexto, 'origem');
      const destino = r.destino && r.destino.nome === r.destinoTexto ? r.destino : await resolverLugar(r.destinoTexto, 'destino');
      const plano = await aoVivo.rotas(origem, destino);
      setRota((x) => ({ ...x, origem, destino: { ...destino, nome: x.destinoTexto }, plano, escolhida: enquadrarMapa ? 0 : Math.min(x.escolhida, Math.max(0, plano.opcoes.length - 1)), carregando: false, erro: plano.opcoes.length ? null : plano.aviso ?? 'Nenhuma opção de ônibus encontrada para esse trajeto agora.' }));
      const c = ctl.current;
      const o = plano.opcoes[0];
      if (c && enquadrarMapa && o) {
        const [w, h] = c.tamanho();
        const coords: [number, number][] = [[origem.lon, origem.lat], [destino.lon, destino.lat], ...o.pernas.flatMap((p) => p.coords)];
        const cam = enquadrar(coords, w, h);
        setSeguindo(null);
        c.easeTo({ ...cam, pitch: 0, bearing: 0 }, 1400);
      }
    } catch (e) {
      setRota((x) => ({ ...x, carregando: false, erro: String((e as Error).message ?? e) }));
    }
  }, [resolverLugar]);
  const rotaRef = useRef(rota);
  rotaRef.current = rota;

  // Link do WhatsApp: /app/mapa?modo=rota&de=lat,lon&para=lat,lon abre a viagem já desenhada.
  const doLink = useRef(false);
  useEffect(() => {
    if (!pronto || doLink.current) return;
    const q = new URLSearchParams(location.search);
    const ponto = (v: string | null) => {
      const [la, lo] = (v ?? '').split(',').map(Number);
      return Number.isFinite(la) && Number.isFinite(lo) && la && lo ? { lat: la, lon: lo } : null;
    };
    const de = ponto(q.get('de')), para = ponto(q.get('para'));
    if (q.get('modo') !== 'rota' || !de || !para) return;
    doLink.current = true;
    const origem = { nome: 'Origem da conversa', ...de }, destino = { nome: 'Destino da conversa', ...para };
    setEstado((e) => ({ ...e, modo: 'rota' }));
    setRota((x) => ({ ...x, origemTexto: origem.nome, destinoTexto: destino.nome, origem, destino }));
    rotaRef.current = { ...rotaRef.current, origemTexto: origem.nome, destinoTexto: destino.nome, origem, destino };
    void planejar(true);
  }, [pronto, planejar, setEstado]);

  // A rota se atualiza com o GPS a cada minuto.
  useEffect(() => {
    if (!modoRota || !rota.plano) return;
    const id = setInterval(() => planejar(false), 60_000);
    return () => clearInterval(id);
  }, [modoRota, rota.plano !== null, planejar]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- o que as outras páginas pedem ----------------------------------------
  useEffect(() => {
    acoes.current = {
      focarLinha: async (servico) => {
        setEstado((e) => ({ ...e, modo: 'linhas', linhas: e.linhas.includes(servico) ? e.linhas : [...e.linhas, servico], camadas: { ...e.camadas, linhas: true, onibus: true } }));
        const l = linhasGtfs.current.get(servico) ?? (await api.linha(servico));
        const c = ctl.current;
        if (!c) return;
        const [w, h] = c.tamanho();
        const alvoCam = enquadrar(l.tracados.flatMap((t) => t.coords), w, h);
        setSeguindo(null);
        c.easeTo({ ...alvoCam, pitch: 0, bearing: 0 }, 1400);
      },
      irPara: (lon, lat, zoom) => {
        setSeguindo(null);
        ctl.current?.flyTo(lon, lat, zoom, 1800);
      },
    };
  }, [acoes, setEstado]);

  // ---- indicadores ----------------------------------------------------------
  const k = estado.kpis;
  const agora = quadro.agora;
  const primeira = opcao?.pernas[0];
  const vivoRota = primeira?.proximos_onibus.find((b) => b.chegada >= agora - 30);
  const esperaRota = primeira ? Math.max(0, (vivoRota ? vivoRota.chegada : primeira.embarque_previsto) - agora) : null;

  return (
    <div className="mapa" style={visivel ? undefined : { visibility: 'hidden' }}>
      <iframe
        ref={iframe}
        title="Mapa dos ônibus do Rio"
        src={`/engine/index.html?lon=-43.3&lat=-16&z=2.4&style=./open-streets-style.json`}
        allow="fullscreen"
      />
      <div className="onibus-camada" ref={camadaOnibus} aria-hidden="true" />

      {!pronto && (
        <div className="carregando" role="status">
          <div>
            <strong>{erro ? 'O mapa não pôde iniciar' : 'Carregando o mapa'}</strong>
            <p>{erro ?? 'Motor gpui-maps (Rust/wasm) e o GPS ao vivo da SMTR…'}</p>
          </div>
        </div>
      )}

      {pronto && (
        <>
          <div className="kpis" aria-live="off">
            {modoRota ? (
              <>
                <div className="kpi kpi--ciano kpi--destaque">
                  <span>Próximo ônibus para o destino</span>
                  <strong>
                    {esperaRota == null ? '—' : esperaRota < 60 ? 'agora' : Math.round(esperaRota / 60)}
                    {esperaRota != null && esperaRota >= 60 && <small>min</small>}
                  </strong>
                  <em>
                    {primeira
                      ? `linha ${primeira.linha} · ${primeira.embarque_ponto} · ${vivoRota ? 'GPS ao vivo' : 'pelo intervalo programado'}`
                      : rota.carregando ? 'calculando…' : 'escolha origem e destino'}
                  </em>
                </div>
                {opcao && (
                  <div className="kpi kpi--verde"><span>Chegada ao destino</span><strong>{horaRio(opcao.chegada_destino)}</strong><em>{Math.round(opcao.duracao_min)} min · {opcao.baldeacoes ? `${opcao.baldeacoes} baldeação` : 'sem baldeação'}</em></div>
                )}
                {opcao && <div className="kpi"><span>Ônibus da rota agora</span><strong>{quadro.ativosSel}</strong><em>linha{linhasVisiveis.length > 1 ? 's' : ''} {linhasVisiveis.join(' + ')}</em></div>}
              </>
            ) : (
              <>
                {k.frota && estado.camadas.frota && (
                  <div className="kpi kpi--navy"><span>Frota em operação</span><strong>{quadro.ativosFrota.toLocaleString('pt-BR')}</strong><em>veículos com GPS agora</em></div>
                )}
                {k.ativos && (
                  <div className="kpi"><span>{sessao.papel === 'cliente' ? 'Ônibus das suas linhas' : 'Ônibus nas linhas'}</span><strong>{quadro.ativosSel}</strong><em>{estado.linhas.length} linha{estado.linhas.length === 1 ? '' : 's'} acompanhada{estado.linhas.length === 1 ? '' : 's'}</em></div>
                )}
                {k.velocidade && (
                  <div className="kpi kpi--verde"><span>Velocidade média</span><strong>{(estado.camadas.frota && k.frota ? quadro.velFrota : quadro.velSel)?.toFixed(0) ?? '—'}<small>km/h</small></strong><em>veículos em movimento</em></div>
                )}
                {k.proximo && meuPonto && (
                  <div className="kpi kpi--ciano">
                    <span>Próximo no seu ponto</span>
                    <strong>{proximoMeuPonto ? (proximoMeuPonto.em_s < 60 ? 'agora' : Math.round(proximoMeuPonto.em_s / 60)) : '—'}{proximoMeuPonto && proximoMeuPonto.em_s >= 60 && <small>min</small>}</strong>
                    <em>{proximoMeuPonto ? `linha ${proximoMeuPonto.servico} · ` : ''}{meuPonto.p.nome}</em>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="controles">
            <button onClick={() => ctl.current?.zoom(1)} aria-label="Aproximar"><Plus size={18} /></button>
            <button onClick={() => ctl.current?.zoom(-1)} aria-label="Afastar"><Minus size={18} /></button>
            <button onClick={() => { setSeguindo(null); ctl.current?.easeTo({ ...RIO }, 1200); }} aria-label="Ver a cidade inteira"><Crosshair size={18} /></button>
            {casa && <button onClick={() => { setSeguindo(null); ctl.current?.flyTo(casa.lon, casa.lat, 15, 1500); }} aria-label="Ir para a minha casa"><Home size={18} /></button>}
            <button onClick={() => ctl.current?.easeTo({ bearing: 0, pitch: 0 }, 600)} aria-label="Norte para cima"><Navigation size={18} /></button>
          </div>

          <div className="relogio modo-mapa">
            <div className="segmentos segmentos--escuro" role="group" aria-label="Modo do mapa">
              <button aria-pressed={!modoRota} onClick={() => setEstado((e) => ({ ...e, modo: 'linhas' }))}><BusFront size={15} /> Linhas ao vivo</button>
              <button aria-pressed={modoRota} onClick={() => setEstado((e) => ({ ...e, modo: 'rota' }))}><RouteIcon size={15} /> Origem → destino</button>
            </div>
            <div className="hora">
              {horaRio(agora)}
              <small>{gpsAt ? `GPS ao vivo · SMTR · ${Math.max(0, Math.round(agora - gpsAt))} s` : 'GPS ao vivo · SMTR'}</small>
            </div>
          </div>

          {modoRota && (
            <form className="rota-form" onSubmit={(ev) => { ev.preventDefault(); planejar(true); }}>
              <label>
                <span><MapPin size={14} /> Origem</span>
                <input value={rota.origemTexto} onChange={(ev) => setRota((x) => ({ ...x, origemTexto: ev.target.value }))} placeholder="Endereço de origem" />
              </label>
              <label>
                <span><MapPin size={14} /> Destino</span>
                <input value={rota.destinoTexto} onChange={(ev) => setRota((x) => ({ ...x, destinoTexto: ev.target.value }))} placeholder="Para onde você vai?" autoFocus />
              </label>
              <button className="rio-btn rio-btn--primary rio-btn--pequeno rio-btn--bloco" disabled={rota.carregando || !rota.destinoTexto.trim()}>
                {rota.carregando ? <Loader2 size={15} className="gira" /> : <Search size={15} />} Ver rota
              </button>
              {rota.erro && <p className="rota-erro">{rota.erro}</p>}
              {rota.plano && rota.plano.opcoes.length > 0 && (
                <ol className="rota-opcoes">
                  {rota.plano.opcoes.map((o, i) => (
                    <li key={i}>
                      <button type="button" aria-pressed={i === rota.escolhida} onClick={() => setRota((x) => ({ ...x, escolhida: i }))}>
                        <span className="rota-linhas">
                          {o.pernas.map((p, j) => (
                            <Selo key={j} servico={p.linha} cor={cores.get(p.linha)?.cor ?? '#00508A'} corTexto={cores.get(p.linha)?.cor_texto} />
                          ))}
                        </span>
                        <span className="rota-info">
                          <b>{horaRio(o.chegada_destino)}</b> · {Math.round(o.duracao_min)} min
                          <small><Footprints size={12} /> {Math.round(o.pernas[0].caminhada_ate_ponto_min)} min até {o.pernas[0].embarque_ponto}</small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </form>
          )}

          {alvo && (
            <div className="detalhe" role="dialog" aria-label="Detalhe">
              <header>
                {alvo.tipo === 'onibus' ? <BusFront size={20} /> : <MapPin size={20} />}
                <strong>
                  {alvo.tipo === 'onibus' ? `Ônibus ${alvo.id}` : alvo.nome}
                  <small>{alvo.tipo === 'onibus' ? cores.get(alvo.servico)?.nome ?? 'Linha não informada' : 'Ponto de parada'}</small>
                </strong>
                <button className="icone-btn" onClick={() => { setAlvo(null); setSeguindo(null); }} aria-label="Fechar"><X size={18} /></button>
              </header>
              <div className="corpo">
                {alvo.tipo === 'onibus' ? (
                  <>
                    <dl>
                      <dt>Linha</dt><dd>{alvo.servico ? <Selo servico={alvo.servico} cor={cores.get(alvo.servico)?.cor ?? '#00508A'} corTexto={cores.get(alvo.servico)?.cor_texto} /> : '—'}</dd>
                      <dt>Velocidade</dt><dd>{alvo.v < 0 ? 'não informada' : `${alvo.v} km/h`}</dd>
                      <dt>Situação</dt><dd style={{ color: corVelocidade(alvo.v) }}>{alvo.v < 0 ? '—' : alvo.v === 0 ? 'Parado' : alvo.v < 15 ? 'Lento' : 'Em movimento'}</dd>
                      <dt>Consórcio</dt><dd>{cores.get(alvo.servico)?.consorcio ?? '—'}</dd>
                    </dl>
                    <button
                      className={`rio-btn rio-btn--pequeno rio-btn--bloco ${seguindo === alvo.id ? 'rio-btn--outline' : 'rio-btn--primary'}`}
                      onClick={() => setSeguindo(seguindo === alvo.id ? null : alvo.id)}
                    >
                      <Navigation size={15} /> {seguindo === alvo.id ? 'Parar de seguir' : 'Seguir este ônibus em 3D'}
                    </button>
                  </>
                ) : (
                  <>
                    <div className="rotulo" style={{ marginBottom: 4 }}>Próximos ônibus (previsão)</div>
                    {chegadasAlvo === null && <p className="vazio">Calculando…</p>}
                    {chegadasAlvo?.map((c, i) => (
                      <div className="chegada" key={i}>
                        <Selo servico={c.servico} cor={cores.get(c.servico)?.cor ?? '#00508A'} corTexto={cores.get(c.servico)?.cor_texto} />
                        <span>{c.veiculo}</span>
                        <b>{minutos(c.em_s)}</b>
                      </div>
                    ))}
                    {chegadasAlvo?.length === 0 && <p className="vazio">Nenhum ônibus com GPS vindo para este ponto agora.</p>}
                    <p className="aviso-poc">Previsão do modelo de chegada sobre o GPS ao vivo da SMTR.</p>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
