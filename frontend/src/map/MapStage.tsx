import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { BusFront, Crosshair, Home, MapPin, Minus, Navigation, Pause, Play, Plus, X } from 'lucide-react';
import { api, hora, posicaoEm, type Chegada, type Evento, type GeoJSON, type Linha, type LinhaResumo, type Meta, type Ponto, type Trilha } from '../api';
import { ESTILOS, MapController, RIO, projetar, type Camera } from './controller';
import type { AcoesMapa, EstadoMapa } from './estado';
import type { Sessao } from '../session';
import { Selo } from '../components/RioChrome';

type Alvo =
  | { tipo: 'onibus'; id: string; servico: string; lon: number; lat: number; v: number; rumo: number }
  | { tipo: 'ponto'; id: string; nome: string; servicos: string[]; lon: number; lat: number };

type Quadro = { t: number; ativosSel: number; velSel: number | null; ativosFrota: number; velFrota: number | null };

type Dados = {
  linhas: Map<string, Linha>;
  trilhas: Map<string, Trilha[]>;
  chegadas: Map<string, Chegada[]>;
  frota: Trilha[] | null;
};

const VELOCIDADES = [1, 10, 30, 60];
const COR_PARADO = '#D93A2B';
const COR_LENTO = '#E5A100';
const COR_FLUINDO = '#0BB975';
const COR_SEM_DADO = '#85868C';

const corVelocidade = (v: number) => (v < 0 ? COR_SEM_DADO : v === 0 ? COR_PARADO : v < 15 ? COR_LENTO : COR_FLUINDO);

/** Cor de uma linha da rede pela velocidade média dos seus veículos na janela. */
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
  const zoom = Math.min(16, Math.log2(Math.min((w * 0.78) / dx, (h * 0.7) / dy)));
  return { lon: (x0 + x1) / 2, lat: (y0 + y1) / 2, zoom };
}

export function MapStage({
  sessao,
  meta,
  resumo,
  eventos,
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
  const [quadro, setQuadro] = useState<Quadro>({ t: 0, ativosSel: 0, velSel: null, ativosFrota: 0, velFrota: null });

  const dados = useRef<Dados>({ linhas: new Map(), trilhas: new Map(), chegadas: new Map(), frota: null });
  const simT = useRef(20 * 60);
  const estadoRef = useRef(estado);
  estadoRef.current = estado;
  const alvoRef = useRef(alvo);
  alvoRef.current = alvo;
  const seguindoRef = useRef(seguindo);
  seguindoRef.current = seguindo;
  /** O que está desenhado e pode ser clicado, do último quadro. */
  const clicaveis = useRef<{ onibus: Alvo[]; frota: Alvo[]; pontos: Alvo[] }>({ onibus: [], frota: [], pontos: [] });

  /** Trilha de um veículo pelo id: resolução cheia se a linha tem, senão a da frota. */
  const indice = useRef(new Map<string, Trilha>());
  const trilhaDe = (id: string): Trilha | undefined => {
    let tr = indice.current.get(id);
    if (!tr) {
      for (const lista of dados.current.trilhas.values()) if ((tr = lista.find((x) => x.id === id))) break;
      tr ??= dados.current.frota?.find((x) => x.id === id);
      if (tr) indice.current.set(id, tr);
    }
    return tr;
  };

  const duracao = meta.t1 - meta.t0;
  const cores = useMemo(() => new Map(resumo.map((l) => [l.servico, l])), [resumo]);
  const escuro = ESTILOS.find((e) => e.id === estado.estilo)?.escuro ?? false;
  const casa = sessao.papel === 'cliente' ? { lon: sessao.cliente.lon, lat: sessao.cliente.lat } : null;

  // ---- o motor ficou pronto -------------------------------------------------
  useEffect(() => {
    const aoPronto = () => {
      const w = iframe.current?.contentWindow;
      if (!w || ctl.current) return;
      ctl.current = new MapController(w);
      setPronto(true);
      // Chegada: do globo até o Rio.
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
    // O iframe pode ter ficado pronto antes deste efeito (recarga a quente).
    const w = iframe.current?.contentWindow as (Window & { gpuiMap?: { map_camera_json(): string } }) | null | undefined;
    try {
      if (w?.gpuiMap && w.gpuiMap.map_camera_json() !== 'null') aoPronto();
    } catch {
      /* ainda carregando */
    }
    return () => removeEventListener('message', ouvir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- dados ----------------------------------------------------------------
  useEffect(() => {
    if (estado.camadas.rede && !rede) api.rede().then(setRede).catch(() => undefined);
  }, [estado.camadas.rede, rede]);

  useEffect(() => {
    if (!estado.camadas.frota && estado.linhas.every((s) => dados.current.trilhas.has(s))) return;
    let vivo = true;
    const precisaFrota = estado.camadas.frota || estado.linhas.some((s) => !meta.destaques.includes(s));
    (async () => {
      if (precisaFrota && !dados.current.frota) {
        dados.current.frota = await api.frota();
        if (vivo) setVersao((v) => v + 1);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [estado.camadas.frota, estado.linhas, meta.destaques]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      await Promise.all(
        estado.linhas.map(async (s) => {
          const d = dados.current;
          if (!d.linhas.has(s)) d.linhas.set(s, await api.linha(s));
          if (!d.chegadas.has(s)) d.chegadas.set(s, await api.chegadas(s));
          if (!d.trilhas.has(s)) {
            const cheio = await api.replay(s);
            if (cheio) d.trilhas.set(s, cheio);
            else {
              // Linha fora dos destaques: a trilha sai da frota amostrada.
              d.frota ??= await api.frota();
              d.trilhas.set(s, d.frota.filter((t) => t.servico === s));
            }
          }
        }),
      );
      if (vivo) setVersao((v) => v + 1);
    })().catch((e) => console.warn('linhas:', e));
    return () => {
      vivo = false;
    };
  }, [estado.linhas]);

  // Cliente: a chegada enquadra as linhas dele (e a casa) assim que carregam.
  const chegou = useRef(false);
  useEffect(() => {
    const c = ctl.current;
    if (!pronto || !c || chegou.current) return;
    const coords = estado.linhas.flatMap((s) => dados.current.linhas.get(s)?.tracados.flatMap((t) => t.coords) ?? []);
    if (estado.linhas.length && !estado.linhas.every((s) => dados.current.linhas.has(s))) return;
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
      for (const tr of dados.current.linhas.get(s)?.tracados ?? []) {
        for (const p of tr.pontos) {
          const d = Math.hypot((p.lon - casa.lon) * 0.921, p.lat - casa.lat) * 111_000;
          if (d < 1200 && (!melhor || d < melhor.d)) melhor = { p, servico: s, d };
        }
      }
    }
    return melhor;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versao, estado.linhas, casa?.lon, casa?.lat]);

  const proximasChegadas = useCallback(
    (pontoId: string, t: number, max = 5) => {
      const out: { servico: string; veiculo: string; em: number }[] = [];
      for (const s of estadoRef.current.linhas) {
        for (const c of dados.current.chegadas.get(s) ?? []) {
          if (c.ponto === pontoId && c.t >= t) out.push({ servico: s, veiculo: c.veiculo, em: c.t - t });
        }
      }
      return out.sort((a, b) => a.em - b.em).slice(0, max);
    },
    [],
  );

  // ---- camadas estáticas ----------------------------------------------------
  useEffect(() => {
    const c = ctl.current;
    if (!pronto || !c) return;
    const { camadas, linhas } = estado;
    // Remove e repõe na ordem: rede por baixo, linhas escolhidas por cima.
    for (const n of ['rede', 'sel-borda', 'sel']) c.remover(n);

    if (camadas.rede && rede) {
      c.linhas(
        'rede',
        rede.features
          .filter((f) => !(camadas.linhas && linhas.includes(String(f.properties.servico))))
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

    const tracados = linhas.flatMap((s) => {
      const l = dados.current.linhas.get(s);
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

    // Pontos de parada das linhas escolhidas (sem repetir o que duas linhas dividem).
    const vistos = new Map<string, Alvo & { tipo: 'ponto' }>();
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
    const pontos = [...vistos.values()];
    clicaveis.current.pontos = pontos;
    const csv = pontos.map((p) => `${p.lon},${p.lat}`);
    c.pontos('pontos-borda', 'lon,lat', csv, { 'circle-color': escuro ? '#ffffff' : '#13335a', 'circle-radius': 4.2 });
    c.pontos('pontos', 'lon,lat', csv, { 'circle-color': escuro ? '#13335a' : '#ffffff', 'circle-radius': 2.6 });
  }, [pronto, versao, rede, escuro, estado.camadas.rede, estado.camadas.linhas, estado.camadas.pontos, estado.corFrota, estado.linhas]);

  // Marcadores com rótulo: a casa e o ponto escolhido.
  useEffect(() => {
    const c = ctl.current;
    if (!pronto || !c) return;
    const m: Parameters<MapController['marcadores']>[0] = [];
    if (estado.camadas.casa && casa) m.push({ lon: casa.lon, lat: casa.lat, label: 'Minha casa', kind: 'address' });
    if (alvo?.tipo === 'ponto') m.push({ lon: alvo.lon, lat: alvo.lat, label: alvo.nome, kind: 'arrival' });
    else if (meuPonto && estado.camadas.casa) m.push({ lon: meuPonto.p.lon, lat: meuPonto.p.lat, label: `Meu ponto · ${meuPonto.p.nome}`, kind: 'arrival' });
    c.marcadores(m);
  }, [pronto, estado.camadas.casa, casa?.lon, casa?.lat, alvo, meuPonto]);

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

  // ---- o relógio do replay e as camadas que se movem -------------------------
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
      if (e.tocando) simT.current = (simT.current + dt * e.vel) % duracao;
      const t = simT.current;

      if (e.girar && !seguindoRef.current) {
        const cam = c.camera();
        c.jumpTo({ pitch: cam.pitch < 20 ? 55 : cam.pitch, bearing: cam.bearing + dt * 7 });
      }

      if (agora - ultOnibus > 90) {
        ultOnibus = agora;
        const lista: (Alvo & { tipo: 'onibus' })[] = [];
        if (e.camadas.onibus) {
          for (const s of e.linhas) {
            for (const tr of dados.current.trilhas.get(s) ?? []) {
              const p = posicaoEm(tr, t);
              if (p) lista.push({ tipo: 'onibus', id: tr.id, servico: s, ...p });
            }
          }
        }
        clicaveis.current.onibus = lista;
        const a = alvoRef.current;
        const trA = a?.tipo === 'onibus' ? trilhaDe(a.id) : undefined;
        const escolhido = trA ? posicaoEm(trA, t) : null;
        for (const n of ['realce', 'onibus-borda', 'onibus']) c.remover(n);
        if (escolhido) c.pontos('realce', 'lon,lat', [`${escolhido.lon},${escolhido.lat}`], { 'circle-color': '#12BBEF', 'circle-radius': 13 });
        c.pontos('onibus-borda', 'lon,lat', lista.map((o) => `${o.lon},${o.lat}`), { 'circle-color': '#ffffff', 'circle-radius': 7.5 });
        c.pontos(
          'onibus',
          'lon,lat,cor',
          lista.map((o) => `${o.lon},${o.lat},${e.corFrota === 'velocidade' ? corVelocidade(o.v) : cores.get(o.servico)?.cor ?? '#00508A'}`),
          { 'circle-color': ['get', 'cor'], 'circle-radius': 5.5 },
        );

        const seg = seguindoRef.current;
        const trS = seg ? trilhaDe(seg) : undefined;
        const sv = trS ? posicaoEm(trS, t) : null;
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
        const frota = dados.current.frota;
        const lista: (Alvo & { tipo: 'onibus' })[] = [];
        if (e.camadas.frota && frota) {
          let soma = 0, movendo = 0;
          const fora = e.camadas.onibus ? new Set(e.linhas) : new Set<string>();
          for (const tr of frota) {
            const p = posicaoEm(tr, t);
            if (!p) continue;
            if (p.v > 0) { soma += p.v; movendo++; }
            if (!fora.has(tr.servico)) lista.push({ tipo: 'onibus', id: tr.id, servico: tr.servico, ...p });
          }
          ativosFrota = lista.length + (e.camadas.onibus ? clicaveis.current.onibus.length : 0);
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

      if (agora - ultQuadro > 330) {
        ultQuadro = agora;
        const on = clicaveis.current.onibus as (Alvo & { tipo: 'onibus' })[];
        const mov = on.filter((o) => o.v > 0);
        setQuadro({
          t,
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
  }, [pronto, duracao, cores]);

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
    const grosso = window.matchMedia('(pointer: coarse)').matches;
    testar(clicaveis.current.onibus, grosso ? 24 : 15);
    if (!melhor) testar(clicaveis.current.pontos, grosso ? 20 : 11);
    if (!melhor) testar(clicaveis.current.frota, grosso ? 16 : 9);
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

  // ---- o que as outras páginas pedem ----------------------------------------
  useEffect(() => {
    acoes.current = {
      focarLinha: async (servico) => {
        setEstado((e) => ({ ...e, linhas: e.linhas.includes(servico) ? e.linhas : [...e.linhas, servico], camadas: { ...e.camadas, linhas: true, onibus: true } }));
        const l = dados.current.linhas.get(servico) ?? (await api.linha(servico));
        const c = ctl.current;
        if (!c) return;
        const [w, h] = c.tamanho();
        const alvoCam = enquadrar(l.tracados.flatMap((t) => t.coords), w, h);
        setSeguindo(null);
        c.easeTo({ ...alvoCam, pitch: 0, bearing: 0 }, 1400);
      },
      irPara: (lon, lat, zoom, t) => {
        if (t !== undefined) simT.current = Math.max(0, Math.min(duracao - 1, t));
        setSeguindo(null);
        ctl.current?.flyTo(lon, lat, zoom, 1800);
      },
    };
  }, [acoes, setEstado, duracao]);

  // ---- indicadores ----------------------------------------------------------
  const t = quadro.t;
  const proximoMeuPonto = meuPonto ? proximasChegadas(meuPonto.p.id, t, 1)[0] : undefined;
  const linhaRef = estado.linhas.map((s) => cores.get(s)).find((l) => l?.ind.intervalo_min != null);
  const eventosAteAgora = eventos.filter((ev) => estado.linhas.includes(ev.servico) && ev.t <= t);
  const comboios = eventosAteAgora.filter((ev) => ev.tipo === 'comboio').length;
  const k = estado.kpis;

  return (
    <div className={alvo ? 'mapa mapa--detalhe' : 'mapa'} style={visivel ? undefined : { visibility: 'hidden' }}>
      <iframe
        ref={iframe}
        title="Mapa dos ônibus do Rio"
        src={`/engine/index.html?lon=-43.3&lat=-16&z=2.4&style=./open-streets-style.json`}
        allow="fullscreen"
      />

      {!pronto && (
        <div className="carregando" role="status">
          <div>
            <strong>{erro ? 'O mapa não pôde iniciar' : 'Carregando o mapa'}</strong>
            <p>{erro ?? 'Motor gpui-maps (Rust/wasm) e os dados da SMTR…'}</p>
          </div>
        </div>
      )}

      {pronto && (
        <>
          <div className="kpis" aria-live="off">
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
                <strong>{proximoMeuPonto ? (proximoMeuPonto.em < 60 ? 'agora' : Math.round(proximoMeuPonto.em / 60)) : '—'}{proximoMeuPonto && proximoMeuPonto.em >= 60 && <small>min</small>}</strong>
                <em>{proximoMeuPonto ? `linha ${proximoMeuPonto.servico} · ` : ''}{meuPonto.p.nome}</em>
              </div>
            )}
            {k.intervalo && linhaRef && (
              <div className="kpi"><span>Intervalo mediano</span><strong>{linhaRef.ind.intervalo_min!.toLocaleString('pt-BR')}<small>min</small></strong><em>linha {linhaRef.servico} · maior {linhaRef.ind.maior_intervalo_min?.toLocaleString('pt-BR')} min</em></div>
            )}
            {k.eventos && (
              <div className={`kpi ${eventosAteAgora.length ? 'kpi--alerta' : ''}`}><span>Eventos até agora</span><strong>{eventosAteAgora.length}</strong><em>{comboios} comboio{comboios === 1 ? '' : 's'} · {eventosAteAgora.length - comboios} buraco{eventosAteAgora.length - comboios === 1 ? '' : 's'}</em></div>
            )}
          </div>

          <div className="controles">
            <button onClick={() => ctl.current?.zoom(1)} aria-label="Aproximar"><Plus size={18} /></button>
            <button onClick={() => ctl.current?.zoom(-1)} aria-label="Afastar"><Minus size={18} /></button>
            <button onClick={() => { setSeguindo(null); ctl.current?.easeTo({ ...RIO }, 1200); }} aria-label="Ver a cidade inteira"><Crosshair size={18} /></button>
            {casa && <button onClick={() => { setSeguindo(null); ctl.current?.flyTo(casa.lon, casa.lat, 15, 1500); }} aria-label="Ir para a minha casa"><Home size={18} /></button>}
            <button onClick={() => ctl.current?.easeTo({ bearing: 0, pitch: 0 }, 600)} aria-label="Norte para cima"><Navigation size={18} /></button>
          </div>

          <div className="relogio">
            <button onClick={() => setEstado((e) => ({ ...e, tocando: !e.tocando }))} aria-label={estado.tocando ? 'Pausar' : 'Continuar'}>
              {estado.tocando ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <div className="hora">{hora(meta, t)}<small>sáb 21/11 · replay GPS</small></div>
            <input
              type="range" min={0} max={duracao - 1} value={Math.floor(t)} aria-label="Instante do replay"
              onChange={(e) => { simT.current = Number(e.target.value); setQuadro((q) => ({ ...q, t: simT.current })); }}
            />
            <div className="vel" role="group" aria-label="Velocidade do replay">
              {VELOCIDADES.map((v) => (
                <button key={v} aria-pressed={estado.vel === v} onClick={() => setEstado((e) => ({ ...e, vel: v, tocando: true }))}>{v}×</button>
              ))}
            </div>
          </div>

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
                    <div className="rotulo" style={{ marginBottom: 4 }}>Próximas chegadas</div>
                    {proximasChegadas(alvo.id, t).map((c, i) => (
                      <div className="chegada" key={i}>
                        <Selo servico={c.servico} cor={cores.get(c.servico)?.cor ?? '#00508A'} corTexto={cores.get(c.servico)?.cor_texto} />
                        <span>{c.veiculo}</span>
                        <b>{c.em < 60 ? 'agora' : `${Math.round(c.em / 60)} min`}</b>
                      </div>
                    ))}
                    {proximasChegadas(alvo.id, t, 1).length === 0 && <p className="vazio">Sem chegada observada daqui até o fim da janela.</p>}
                    <p className="aviso-poc">Linhas: {alvo.servicos.join(', ')} · chegadas observadas no GPS (replay).</p>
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
