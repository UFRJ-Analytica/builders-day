// A ponte entre a página do motor (este iframe) e o app React (a página de
// fora, mesma origem). O app chama `iframe.contentWindow.gpuiMap.*` direto;
// daqui só saem avisos: o mapa ficou pronto, e cliques/hover no canvas.
const titulo = document.querySelector('#boot h2');
if (titulo) titulo.textContent = 'Monitor da Mobilidade';
const estagio = document.getElementById('bootstage');
if (estagio && /loading/.test(estagio.textContent)) estagio.textContent = 'carregando o motor do mapa…';

const avisar = (msg) => { try { parent.postMessage({ origem: 'rio-map', ...msg }, location.origin); } catch (_) {} };

let pronto = false;
const aoFicarPronto = () => {
  if (pronto) return;
  pronto = true;
  const q = new URLSearchParams(location.search);
  const n = (k, d) => { const v = parseFloat(q.get(k)); return Number.isFinite(v) ? v : d; };
  window.gpuiHome = [n('lon', -43.33), n('lat', -22.92), n('z', 10.4), n('pitch', 0), n('bearing', 0)];
  avisar({ tipo: 'pronto' });
};
// `gpui-map-ready` sai quando o módulo carregou, mas o mapa em si nasce um
// pouco depois (estilo, adaptador gráfico). Pronto de verdade é quando a
// câmera responde: só então as camadas são aceitas.
const espera = setInterval(() => {
  let camera = 'null';
  try { camera = window.gpuiMap ? window.gpuiMap.map_camera_json() : 'null'; } catch (_) {}
  if (camera !== 'null') { clearInterval(espera); aoFicarPronto(); }
}, 120);

// Erro fatal de inicialização (sem WebGPU nem WebGL2, por exemplo).
addEventListener('error', (e) => avisar({ tipo: 'erro', mensagem: String(e.message || e) }));
addEventListener('unhandledrejection', (e) => avisar({ tipo: 'erro', mensagem: String(e.reason || e) }));

// Clique = soltar o ponteiro quase onde apertou. Arrasto é do mapa.
const canvas = document.getElementById('map');
let inicio = null;
canvas.addEventListener('pointerdown', (e) => { inicio = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointerup', (e) => {
  if (!inicio) return;
  const d = Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y);
  if (d < 5 && performance.now() - inicio.t < 600) {
    avisar({ tipo: 'clique', x: e.clientX, y: e.clientY, w: innerWidth, h: innerHeight });
  }
  inicio = null;
});
let ultimoHover = 0;
canvas.addEventListener('pointermove', (e) => {
  if (e.buttons) return;
  const agora = performance.now();
  if (agora - ultimoHover < 60) return;
  ultimoHover = agora;
  avisar({ tipo: 'hover', x: e.clientX, y: e.clientY, w: innerWidth, h: innerHeight });
});
canvas.addEventListener('pointerleave', () => avisar({ tipo: 'hover', x: -1, y: -1, w: innerWidth, h: innerHeight }));
