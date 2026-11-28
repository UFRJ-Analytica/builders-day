// O lado TypeScript do SDK de mapa: embrulha o que o motor gpui-maps (wasm)
// exporta dentro do iframe `/engine/`. O app nunca fala com `gpuiMap` direto.

export type Camera = { lon: number; lat: number; zoom: number; pitch: number; bearing: number };

type Motor = {
  map_camera_json(): string;
  map_ease_to(lon: number, lat: number, zoom: number, pitch: number, bearing: number, ms: number): void;
  map_jump_to(lon: number, lat: number, zoom: number, pitch: number, bearing: number): void;
  map_set_style(url: string): Promise<void>;
  map_add_geojson(nome: string, geojson: string, paint: string): void;
  map_add_csv(nome: string, csv: string, paint: string): void;
  map_remove_source(nome: string): boolean;
  flyTo(lon: number, lat: number, zoom: number, ms?: number): void;
  setMarkers(pontos: { lon: number; lat: number; label: string; kind: 'address' | 'arrival' }[]): void;
  clearMarkers(): void;
};

export const ESTILOS = [
  { id: 'ruas', nome: 'Ruas', url: './open-streets-style.json', escuro: false, amostra: 'linear-gradient(135deg,#f7f3ea 0 45%,#f6c453 45% 55%,#8fd0f5 55%)' },
  { id: 'claro', nome: 'Claro', url: './open-light-style.json', escuro: false, amostra: 'linear-gradient(135deg,#fafafa 0 45%,#d9dde3 45% 55%,#cfe3f1 55%)' },
  { id: 'escuro', nome: 'Escuro', url: './open-dark-style.json', escuro: true, amostra: 'linear-gradient(135deg,#1c2028 0 45%,#3b4352 45% 55%,#0e1626 55%)' },
  { id: 'liberty', nome: 'Liberty', url: './liberty-style.json', escuro: false, amostra: 'linear-gradient(135deg,#f3efe6 0 45%,#e9a03b 45% 55%,#a6cdf0 55%)' },
  { id: 'relevo', nome: 'Relevo', url: './open-terrain-style.json', escuro: false, amostra: 'linear-gradient(135deg,#dfe8cf 0 45%,#a9c58c 45% 55%,#9cc7e8 55%)' },
  { id: 'noturno', nome: 'Noturno', url: './open-swat-routes-dark-style.json', escuro: true, amostra: 'linear-gradient(135deg,#0b1220 0 45%,#12BBEF 45% 55%,#13335a 55%)' },
] as const;

export type EstiloId = (typeof ESTILOS)[number]['id'];

export const RIO: Camera = { lon: -43.33, lat: -22.925, zoom: 10.4, pitch: 0, bearing: 0 };

const TILE = 512;
const RAD = Math.PI / 180;
/** FOV vertical do motor: 60° (`render::camera::FOV_Y_RADIANS_F64`). */
const TAN_MEIO_FOV = Math.tan(Math.PI / 6);

function mercator(lon: number, lat: number, zoom: number): [number, number] {
  const mundo = TILE * 2 ** zoom;
  const x = ((lon + 180) / 360) * mundo;
  const y = ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / Math.PI) / 2) * mundo;
  return [x, y];
}

/** Projeta lon/lat para pixels CSS do mapa, com a câmera dada (inclinação e giro incluídos). */
export function projetar(cam: Camera, lon: number, lat: number, w: number, h: number): [number, number] | null {
  const [cx, cy] = mercator(cam.lon, cam.lat, cam.zoom);
  const [mx, my] = mercator(lon, lat, cam.zoom);
  const leste = mx - cx;
  const norte = cy - my;
  const b = cam.bearing * RAD;
  const u = leste * Math.cos(b) - norte * Math.sin(b);
  const v = leste * Math.sin(b) + norte * Math.cos(b);
  const p = cam.pitch * RAD;
  const d = (0.5 * h) / TAN_MEIO_FOV;
  const z = d + v * Math.sin(p);
  if (z < d * 0.05) return null;
  return [w / 2 + (u * d) / z, h / 2 - (v * Math.cos(p) * d) / z];
}

export class MapController {
  private g: Motor;
  private fontes = new Set<string>();

  constructor(private janela: Window) {
    this.g = (janela as unknown as { gpuiMap: Motor }).gpuiMap;
  }

  camera(): Camera {
    try {
      return JSON.parse(this.g.map_camera_json()) ?? RIO;
    } catch {
      return RIO;
    }
  }

  tamanho(): [number, number] {
    return [this.janela.innerWidth, this.janela.innerHeight];
  }

  projetar(lon: number, lat: number, cam = this.camera()): [number, number] | null {
    const [w, h] = this.tamanho();
    return projetar(cam, lon, lat, w, h);
  }

  easeTo(c: Partial<Camera>, ms = 900) {
    this.g.map_ease_to(c.lon ?? NaN, c.lat ?? NaN, c.zoom ?? NaN, c.pitch ?? NaN, c.bearing ?? NaN, ms);
  }

  jumpTo(c: Partial<Camera>) {
    const a = this.camera();
    this.g.map_jump_to(c.lon ?? a.lon, c.lat ?? a.lat, c.zoom ?? a.zoom, c.pitch ?? NaN, c.bearing ?? NaN);
  }

  flyTo(lon: number, lat: number, zoom: number, ms?: number) {
    this.g.flyTo(lon, lat, zoom, ms);
  }

  zoom(delta: number) {
    const c = this.camera();
    this.easeTo({ lon: c.lon, lat: c.lat, zoom: Math.max(1, Math.min(19, c.zoom + delta)) }, 250);
  }

  async estilo(url: string) {
    await this.g.map_set_style(url);
  }

  /**
   * Linhas e polígonos (GeoJSON). A pintura vai nas `properties` de cada
   * feature (`line-color`, `line-width`, `line-opacity`, `fill-color`...):
   * é o que o motor chama de pintura própria da feature.
   */
  linhas(nome: string, features: object[]) {
    if (features.length === 0) {
      this.remover(nome);
      return;
    }
    try {
      this.g.map_add_geojson(nome, JSON.stringify({ type: 'FeatureCollection', features }), '');
      this.fontes.add(nome);
    } catch (e) {
      console.warn(`camada ${nome}:`, e);
    }
  }

  /** Pontos (círculos), a partir de linhas CSV `lon,lat,...`. Vazio remove a camada. */
  pontos(nome: string, cabecalho: string, linhas: string[], paint: object) {
    if (linhas.length === 0) {
      this.remover(nome);
      return;
    }
    try {
      this.g.map_add_csv(nome, `${cabecalho}\n${linhas.join('\n')}`, JSON.stringify(paint));
      this.fontes.add(nome);
    } catch (e) {
      console.warn(`camada ${nome}:`, e);
    }
  }

  remover(nome: string) {
    if (!this.fontes.has(nome)) return;
    this.fontes.delete(nome);
    try {
      this.g.map_remove_source(nome);
    } catch {
      /* já não existia */
    }
  }

  marcadores(pontos: { lon: number; lat: number; label: string; kind: 'address' | 'arrival' }[]) {
    try {
      if (pontos.length) this.g.setMarkers(pontos);
      else this.g.clearMarkers();
    } catch (e) {
      console.warn('marcadores:', e);
    }
  }
}
