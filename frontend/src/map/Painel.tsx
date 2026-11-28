import { useState } from 'react';
import { Activity, Box, BusFront, Globe2, Layers, Map as MapIcon, Palette, Search, X } from 'lucide-react';
import type { LinhaResumo } from '../api';
import { ESTILOS } from './controller';
import type { AcoesMapa, Camadas, EstadoMapa, Kpis, Visao } from './estado';
import type { Sessao } from '../session';
import { Selo } from '../components/RioChrome';

function Alternar({ rotulo, nota, valor, aoMudar }: { rotulo: string; nota?: string; valor: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <label className="alternar">
      <input type="checkbox" checked={valor} onChange={(e) => aoMudar(e.target.checked)} />
      <span className="trilho" />
      {rotulo}
      {nota && <small>{nota}</small>}
    </label>
  );
}

const CAMADAS: { k: keyof Camadas; rotulo: string; nota?: string; soCliente?: boolean }[] = [
  { k: 'linhas', rotulo: 'Traçado das linhas' },
  { k: 'onibus', rotulo: 'Ônibus das linhas', nota: 'ao vivo' },
  { k: 'pontos', rotulo: 'Pontos de parada' },
  { k: 'casa', rotulo: 'Minha casa e meu ponto', soCliente: true },
  { k: 'frota', rotulo: 'Frota inteira da cidade', nota: '4 mil veículos' },
  { k: 'rede', rotulo: 'Rede completa de linhas', nota: '494 linhas' },
];

const KPIS: { k: keyof Kpis; rotulo: string; soCliente?: boolean }[] = [
  { k: 'frota', rotulo: 'Frota em operação' },
  { k: 'ativos', rotulo: 'Ônibus nas linhas' },
  { k: 'velocidade', rotulo: 'Velocidade média' },
  { k: 'proximo', rotulo: 'Próximo ônibus no meu ponto', soCliente: true },
  { k: 'intervalo', rotulo: 'Intervalo mediano' },
  { k: 'eventos', rotulo: 'Comboios e buracos' },
];

const VISOES: { id: Visao; rotulo: string; icone: JSX.Element }[] = [
  { id: '2d', rotulo: '2D', icone: <MapIcon size={14} /> },
  { id: '3d', rotulo: '3D', icone: <Box size={14} /> },
  { id: 'globo', rotulo: 'Globo', icone: <Globe2 size={14} /> },
];

export function Painel({
  sessao, resumo, estado, setEstado, acoes, visivel,
}: {
  visivel: boolean;
  sessao: Sessao;
  resumo: LinhaResumo[];
  estado: EstadoMapa;
  setEstado: (f: (e: EstadoMapa) => EstadoMapa) => void;
  acoes: React.MutableRefObject<AcoesMapa | null>;
}) {
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState(false);
  const cliente = sessao.papel === 'cliente';
  const termo = busca.trim().toLowerCase();
  const sugestoes = termo
    ? resumo.filter((l) => !estado.linhas.includes(l.servico) && (l.servico.toLowerCase().includes(termo) || l.nome.toLowerCase().includes(termo))).slice(0, 8)
    : [];
  const camada = (k: keyof Camadas, v: boolean) => setEstado((e) => ({ ...e, camadas: { ...e.camadas, [k]: v } }));
  const kpi = (k: keyof Kpis, v: boolean) => setEstado((e) => ({ ...e, kpis: { ...e.kpis, [k]: v } }));

  if (!visivel) return null;

  return (
    <>
    <button className="painel-abrir" aria-expanded={aberto} aria-controls="painel-mapa" onClick={() => setAberto((a) => !a)}>
      <Layers size={18} /> Camadas e linhas
    </button>
    <aside id="painel-mapa" className={aberto ? 'painel painel--aberto' : 'painel'} aria-label="Controles do mapa">
      <div className="painel__topo">
        <span className="painel__alca" aria-hidden="true" />
        <button className="icone-btn painel__fechar" onClick={() => setAberto(false)} aria-label="Fechar painel"><X size={20} /></button>
        <h2>Mapa</h2>
        <p>{cliente ? 'Suas linhas, seu ponto e os ônibus em movimento.' : 'Operação da frota e indicadores por linha.'}</p>
      </div>

      <section className="grupo">
        <h3><Palette size={15} /> Visualização</h3>
        <div className="estilos">
          {ESTILOS.map((s) => (
            <button key={s.id} className="estilo" aria-pressed={estado.estilo === s.id} onClick={() => setEstado((e) => ({ ...e, estilo: s.id }))}>
              <i style={{ background: s.amostra }} />
              <span>{s.nome}</span>
            </button>
          ))}
        </div>
        <div className="segmentos" style={{ marginTop: 10 }} role="group" aria-label="Câmera">
          {VISOES.map((v) => (
            <button key={v.id} aria-pressed={estado.visao === v.id} onClick={() => setEstado((e) => ({ ...e, visao: v.id, girar: v.id === '3d' ? e.girar : false }))}>
              {v.icone} {v.rotulo}
            </button>
          ))}
        </div>
        <div style={{ marginTop: 6 }}>
          <Alternar rotulo="Sobrevoo (girar a câmera)" valor={estado.girar} aoMudar={(v) => setEstado((e) => ({ ...e, girar: v, visao: v ? '3d' : e.visao }))} />
        </div>
      </section>

      <section className="grupo">
        <h3><BusFront size={15} /> {cliente ? 'Minhas linhas' : 'Linhas acompanhadas'} <small>{estado.linhas.length}</small></h3>
        {estado.linhas.map((s) => {
          const l = resumo.find((x) => x.servico === s);
          return (
            <div className="linha-item" key={s}>
              <button className="icone-btn" style={{ padding: 0 }} onClick={() => acoes.current?.focarLinha(s)} aria-label={`Enquadrar a linha ${s}`}>
                <Selo servico={s} cor={l?.cor ?? '#00508A'} corTexto={l?.cor_texto} />
              </button>
              <span className="nome" title={l?.nome}>{l?.nome ?? '—'}</span>
              <button className="icone-btn" onClick={() => setEstado((e) => ({ ...e, linhas: e.linhas.filter((x) => x !== s) }))} aria-label={`Remover a linha ${s}`}><X size={15} /></button>
            </div>
          );
        })}
        {estado.linhas.length === 0 && <p className="vazio">Nenhuma linha. Busque abaixo para acompanhar.</p>}
        <div className="busca">
          <Search size={15} />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Adicionar linha (número ou nome)" aria-label="Adicionar linha" />
        </div>
        {sugestoes.length > 0 && (
          <div className="sugestoes">
            {sugestoes.map((l) => (
              <button key={l.servico} onClick={() => { setBusca(''); acoes.current?.focarLinha(l.servico); }}>
                <Selo servico={l.servico} cor={l.cor} corTexto={l.cor_texto} /> {l.nome}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="grupo">
        <h3><Layers size={15} /> Camadas</h3>
        {CAMADAS.filter((c) => !c.soCliente || cliente).map((c) => (
          <Alternar key={c.k} rotulo={c.rotulo} nota={c.nota} valor={estado.camadas[c.k]} aoMudar={(v) => camada(c.k, v)} />
        ))}
        <div className="rotulo" style={{ margin: '10px 0 6px' }}>Colorir ônibus e rede por</div>
        <div className="segmentos" role="group" aria-label="Cor dos ônibus">
          <button aria-pressed={estado.corFrota === 'linha'} onClick={() => setEstado((e) => ({ ...e, corFrota: 'linha' }))}>Linha</button>
          <button aria-pressed={estado.corFrota === 'velocidade'} onClick={() => setEstado((e) => ({ ...e, corFrota: 'velocidade' }))}>Velocidade</button>
        </div>
        {estado.corFrota === 'velocidade' && (
          <div className="legenda">
            <span><i style={{ background: '#0BB975' }} />Fluindo</span>
            <span><i style={{ background: '#E5A100' }} />Lento</span>
            <span><i style={{ background: '#D93A2B' }} />Parado</span>
            <span><i style={{ background: '#85868C' }} />Sem dado</span>
          </div>
        )}
      </section>

      <section className="grupo">
        <h3><Activity size={15} /> Indicadores no mapa</h3>
        {KPIS.filter((c) => !c.soCliente || cliente).map((c) => (
          <Alternar key={c.k} rotulo={c.rotulo} valor={estado.kpis[c.k]} aoMudar={(v) => kpi(c.k, v)} />
        ))}
      </section>
    </aside>
    </>
  );
}
