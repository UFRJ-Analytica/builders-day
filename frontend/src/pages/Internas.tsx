import { useMemo, useState } from 'react';
import { AlertTriangle, MapPinned, Search, Users } from 'lucide-react';
import { hora, type Evento, type LinhaResumo, type Meta } from '../api';
import { Selo } from '../components/RioChrome';
import { BAIRROS, gravarSessao, type Sessao } from '../session';

const n1 = (v: number | null | undefined, sufixo = '') => (v == null ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}${sufixo}`);

export function Rotas({ resumo, minhas, verNoMapa }: { resumo: LinhaResumo[]; minhas: string[]; verNoMapa: (s: string) => void }) {
  const [busca, setBusca] = useState('');
  const [so, setSo] = useState<'todas' | 'minhas' | 'gps'>('todas');
  const termo = busca.trim().toLowerCase();
  const linhas = useMemo(
    () =>
      resumo
        .filter((l) => (so === 'minhas' ? minhas.includes(l.servico) : so === 'gps' ? l.ind.veiculos > 0 : true))
        .filter((l) => !termo || l.servico.toLowerCase().includes(termo) || l.nome.toLowerCase().includes(termo) || l.consorcio.toLowerCase().includes(termo))
        .sort((a, b) => Number(minhas.includes(b.servico)) - Number(minhas.includes(a.servico)) || b.ind.veiculos - a.ind.veiculos),
    [resumo, minhas, termo, so],
  );
  return (
    <div className="interna" id="conteudo">
      <h1 className="rio-h1">Rotas</h1>
      <p className="rio-meta">{resumo.length} linhas do GTFS · indicadores do GPS de sábado, 21/11/2026, 10h às 11h30</p>
      <div className="filtros">
        <div className="busca"><Search size={15} /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Linha, destino ou consórcio" aria-label="Buscar linha" /></div>
        <div className="segmentos" role="group" aria-label="Filtro">
          <button aria-pressed={so === 'todas'} onClick={() => setSo('todas')}>Todas</button>
          <button aria-pressed={so === 'minhas'} onClick={() => setSo('minhas')}>Acompanhadas</button>
          <button aria-pressed={so === 'gps'} onClick={() => setSo('gps')}>Com GPS</button>
        </div>
      </div>
      <div className="tabela-wrap"><table className="tabela">
        <thead>
          <tr><th>Linha</th><th>Itinerário</th><th>Consórcio</th><th className="num">Extensão</th><th className="num">Veículos</th><th className="num">Vel. média</th><th className="num">Intervalo</th><th className="num">Comboios</th><th className="num">Buracos</th><th /></tr>
        </thead>
        <tbody>
          {linhas.slice(0, 150).map((l) => (
            <tr key={l.servico}>
              <td><Selo servico={l.servico} cor={l.cor} corTexto={l.cor_texto} /></td>
              <td>{l.nome}</td>
              <td>{l.consorcio}</td>
              <td className="num">{n1(l.km, ' km')}</td>
              <td className="num">{l.ind.veiculos || '—'}</td>
              <td className="num">{l.ind.veiculos ? n1(l.ind.vel_media, ' km/h') : '—'}</td>
              <td className="num">{n1(l.ind.intervalo_min, ' min')}</td>
              <td className="num">{l.destaque ? l.ind.comboios : '—'}</td>
              <td className="num">{l.destaque ? l.ind.buracos : '—'}</td>
              <td className="num"><button className="rio-btn rio-btn--outline rio-btn--pequeno" onClick={() => verNoMapa(l.servico)}><MapPinned size={14} /> Ver no mapa</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {linhas.length > 150 && <p className="aviso-poc">Mostrando 150 de {linhas.length}. Refine a busca para ver as demais.</p>}
      {linhas.length === 0 && <p className="vazio" style={{ marginTop: 16 }}>Nenhuma linha com esse filtro.</p>}
    </div>
  );
}

export function Eventos({ meta, eventos, resumo, minhas, verNoMapa }: { meta: Meta; eventos: Evento[]; resumo: LinhaResumo[]; minhas: string[]; verNoMapa: (e: Evento) => void }) {
  const [so, setSo] = useState<'todos' | 'minhas' | 'comboio' | 'buraco'>('todos');
  const lista = eventos.filter((e) => (so === 'minhas' ? minhas.includes(e.servico) : so === 'todos' ? true : e.tipo === so));
  const cor = (s: string) => resumo.find((l) => l.servico === s);
  const comboios = eventos.filter((e) => e.tipo === 'comboio').length;
  return (
    <div className="interna" id="conteudo">
      <h1 className="rio-h1">Eventos</h1>
      <p className="rio-meta">Candidatos a evento detectados nas chegadas observadas · não são ocorrências confirmadas pela SMTR</p>
      <div className="resumo">
        <div className="kpi kpi--alerta"><span>Comboios</span><strong>{comboios}</strong><em>intervalo menor que 2 min</em></div>
        <div className="kpi kpi--perigo"><span>Buracos</span><strong>{eventos.length - comboios}</strong><em>intervalo acima do dobro da mediana</em></div>
        <div className="kpi"><span>Linhas monitoradas</span><strong>{new Set(eventos.map((e) => e.servico)).size}</strong><em>com chegadas observadas</em></div>
      </div>
      <div className="filtros">
        <div className="segmentos" role="group" aria-label="Filtro">
          <button aria-pressed={so === 'todos'} onClick={() => setSo('todos')}>Todos</button>
          <button aria-pressed={so === 'minhas'} onClick={() => setSo('minhas')}>Acompanhadas</button>
          <button aria-pressed={so === 'comboio'} onClick={() => setSo('comboio')}>Comboios</button>
          <button aria-pressed={so === 'buraco'} onClick={() => setSo('buraco')}>Buracos</button>
        </div>
      </div>
      <div className="tabela-wrap"><table className="tabela">
        <thead><tr><th>Hora</th><th>Tipo</th><th>Linha</th><th>Sentido</th><th>Ponto de medição</th><th className="num">Intervalo</th><th className="num">Mediana</th><th /></tr></thead>
        <tbody>
          {lista.map((e, i) => (
            <tr key={i}>
              <td className="num" style={{ textAlign: 'left' }}>{hora(meta, e.t)}</td>
              <td><span className={`etiqueta etiqueta--${e.tipo}`}>{e.tipo === 'comboio' ? <Users size={13} /> : <AlertTriangle size={13} />}{e.tipo}</span></td>
              <td><Selo servico={e.servico} cor={cor(e.servico)?.cor ?? '#00508A'} corTexto={cor(e.servico)?.cor_texto} /></td>
              <td>{e.destino}</td>
              <td>{e.ponto_nome || e.ponto}</td>
              <td className="num">{n1(e.intervalo_min, ' min')}</td>
              <td className="num">{n1(e.mediana_min, ' min')}</td>
              <td className="num"><button className="rio-btn rio-btn--outline rio-btn--pequeno" onClick={() => verNoMapa(e)} disabled={!e.lon}><MapPinned size={14} /> Ver no mapa</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {lista.length === 0 && <p className="vazio" style={{ marginTop: 16 }}>Nenhum evento com esse filtro.</p>}
    </div>
  );
}

export function Configuracoes({ sessao, aoSalvar }: { sessao: Sessao; aoSalvar: (s: Sessao) => void }) {
  const [c, setC] = useState(sessao.cliente);
  const [salvo, setSalvo] = useState(false);
  const mudar = (parte: Partial<typeof c>) => { setC((a) => ({ ...a, ...parte })); setSalvo(false); };
  const salvar = (e: React.FormEvent) => {
    e.preventDefault();
    const nova = { ...sessao, cliente: c };
    gravarSessao(nova);
    aoSalvar(nova);
    setSalvo(true);
  };
  return (
    <div className="interna" id="conteudo">
      <h1 className="rio-h1">Configurações</h1>
      <p className="rio-meta">Perfil: {sessao.papel === 'gestor' ? 'Gestor' : sessao.convidado ? 'Cliente (visitante)' : 'Cliente'}</p>
      <form className="cartao" style={{ maxWidth: 720, marginTop: 20 }} onSubmit={salvar}>
        <h2>Meus dados</h2>
        <p>Usados para marcar sua casa no mapa e enviar avisos das suas linhas.</p>
        <div className="grade-2">
          <div className="campo"><label htmlFor="c-nome">Nome</label><input id="c-nome" value={c.nome} onChange={(e) => mudar({ nome: e.target.value })} /></div>
          <div className="campo"><label htmlFor="c-cel">Celular (WhatsApp)</label><input id="c-cel" value={c.celular} onChange={(e) => mudar({ celular: e.target.value })} /></div>
          <div className="campo">
            <label htmlFor="c-bairro">Bairro</label>
            <select id="c-bairro" value={c.bairro} onChange={(e) => { const b = BAIRROS.find((x) => x.bairro === e.target.value)!; mudar({ bairro: b.bairro, logradouro: b.logradouro, cep: b.cep, lon: b.lon, lat: b.lat }); }}>
              {BAIRROS.map((b) => <option key={b.bairro}>{b.bairro}</option>)}
            </select>
          </div>
          <div className="campo"><label htmlFor="c-log">Logradouro</label><input id="c-log" value={c.logradouro} onChange={(e) => mudar({ logradouro: e.target.value })} /></div>
        </div>
        <label className="marcar"><input type="checkbox" checked={c.alertasWhatsapp} onChange={(e) => mudar({ alertasWhatsapp: e.target.checked })} /> Receber avisos das minhas linhas pelo WhatsApp.</label>
        <label className="marcar"><input type="checkbox" checked={c.acessibilidade} onChange={(e) => mudar({ acessibilidade: e.target.checked })} /> Preciso de veículo com acessibilidade.</label>
        <div className="acoes">
          <button className="rio-btn rio-btn--primary" type="submit">Salvar</button>
          {salvo && <span style={{ alignSelf: 'center', color: 'var(--rio-green)', fontWeight: 600 }}>Salvo.</span>}
        </div>
      </form>
    </div>
  );
}
