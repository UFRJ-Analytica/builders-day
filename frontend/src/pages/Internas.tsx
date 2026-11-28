import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Edit3, Home, MapPinned, Plus, Radio, Search, Sparkles, Users, X } from 'lucide-react';
import { api, hora, type DecisaoHumana, type Evento, type ItemTriagem, type LinhaResumo, type Meta, type MetricasTriagem, type StatusMonitoramento, type TipoEvento } from '../api';
import { aoVivo } from '../api';
import { Selo } from '../components/RioChrome';
import { gravarSessao, type Sessao } from '../session';

function distanciaMetros(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formataDist(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

function horaItem(meta: Meta, it: ItemTriagem): string {
  if (it.origem_deteccao === 'ao_vivo' || it.t === 0) {
    const ms = Date.parse(it.detectado_em);
    if (!Number.isNaN(ms)) {
      const s = Math.floor(ms / 1000) - 3 * 3600;
      const hh = Math.floor((((s % 86400) + 86400) % 86400) / 3600);
      const mm = Math.floor((((s % 3600) + 3600) % 3600) / 60);
      return `${String(hh).padStart(2, '0')}h${String(mm).padStart(2, '0')}`;
    }
  }
  return hora(meta, it.t);
}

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
      <table className="tabela">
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
      </table>
      {linhas.length > 150 && <p className="aviso-poc">Mostrando 150 de {linhas.length}. Refine a busca para ver as demais.</p>}
      {linhas.length === 0 && <p className="vazio" style={{ marginTop: 16 }}>Nenhuma linha com esse filtro.</p>}
    </div>
  );
}

const ROTULO_TIPO: Record<TipoEvento, string> = {
  desvio: 'Desvio',
  buraco: 'Buraco',
  atraso: 'Atraso',
  viagem_nao_saiu: 'Não saiu',
  comboio: 'Comboio',
};

export function Eventos({
  sessao,
  meta,
  eventos,
  resumo,
  minhas,
  verNoMapa,
}: {
  sessao: Sessao;
  meta: Meta;
  eventos: Evento[];
  resumo: LinhaResumo[];
  minhas: string[];
  verNoMapa: (e: { servico: string; lon: number; lat: number; t: number }) => void;
}) {
  const ehGestor = sessao.papel === 'gestor';
  const [itens, setItens] = useState<ItemTriagem[]>([]);
  const [metricas, setMetricas] = useState<MetricasTriagem | null>(null);
  const [monitoramento, setMonitoramento] = useState<StatusMonitoramento | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [statusFiltro, setStatusFiltro] = useState<'pendentes' | 'decididos' | 'homologados' | 'todos'>(ehGestor ? 'pendentes' : 'homologados');
  const [tipoFiltro, setTipoFiltro] = useState<'todos' | 'minhas' | TipoEvento>('todos');
  const [rascunhos, setRascunhos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    const carregar = () => {
      api
        .triagem()
        .then((res) => {
          if (!ativo) return;
          setItens(res.itens);
          setMetricas(res.metricas);
          setMonitoramento(res.monitoramento ?? null);
          setErro(null);
        })
        .catch((e) => {
          if (!ativo) return;
          setErro(String(e.message ?? e));
        })
        .finally(() => {
          if (ativo) setCarregando(false);
        });
    };
    carregar();
    const timer = setInterval(carregar, 10000);
    return () => {
      ativo = false;
      clearInterval(timer);
    };
  }, []);

  const cor = (s: string) => resumo.find((l) => l.servico === s);
  const operador = `${sessao.cliente.nome || 'Operador'} (${sessao.papel === 'gestor' ? 'CCO' : 'time'})`;

  const atualizarItem = (novo: ItemTriagem, novasMetricas: MetricasTriagem) => {
    setItens((prev) => {
      const existe = prev.some((x) => x.id_evento === novo.id_evento);
      return existe ? prev.map((x) => (x.id_evento === novo.id_evento ? novo : x)) : [novo, ...prev];
    });
    setMetricas(novasMetricas);
  };

  const decidir = async (item: ItemTriagem, decisao: DecisaoHumana) => {
    if (!ehGestor) return;
    setOcupado(item.id_evento);
    setErro(null);
    try {
      const textoEditado = rascunhos[item.id_evento] ?? item.texto_final ?? item.texto_sugerido;
      const res = await api.decidirTriagem(item.id_evento, {
        decisao_humana: decisao,
        operador,
        papel: sessao.papel,
        texto_final: textoEditado,
      });
      atualizarItem(res.item, res.metricas);
    } catch (e) {
      setErro(String(e instanceof Error ? e.message : e));
    } finally {
      setOcupado(null);
    }
  };

  const reavaliarIA = async (item: ItemTriagem) => {
    setOcupado(item.id_evento);
    setErro(null);
    try {
      const res = await api.avaliarTriagem(item.id_evento);
      atualizarItem(res.item, res.metricas);
      setRascunhos((r) => ({ ...r, [item.id_evento]: res.item.texto_sugerido }));
    } catch (e) {
      setErro(String(e instanceof Error ? e.message : e));
    } finally {
      setOcupado(null);
    }
  };

  const simularDesvio = async () => {
    setOcupado('simular');
    setErro(null);
    try {
      const res = await api.simularEvento({
        tipo: 'desvio',
        servico: '557',
        destino: 'Copacabana',
        ponto_nome: 'Av. Nossa Sra. de Copacabana (Posto 4)',
      });
      atualizarItem(res.item, res.metricas);
      setStatusFiltro('pendentes');
      setTipoFiltro('todos');
    } catch (e) {
      setErro(String(e instanceof Error ? e.message : e));
    } finally {
      setOcupado(null);
    }
  };

  const lista = useMemo(() => {
    const casaLat = sessao.cliente.lat;
    const casaLon = sessao.cliente.lon;
    const filtrados = itens.filter((it) => {
      if (!ehGestor) {
        if (!it.homologado_para_aviso) return false;
      } else {
        if (statusFiltro === 'pendentes' && it.decisao_humana !== null) return false;
        if (statusFiltro === 'decididos' && it.decisao_humana === null) return false;
        if (statusFiltro === 'homologados' && !it.homologado_para_aviso) return false;
      }
      if (tipoFiltro === 'minhas') return minhas.includes(it.servico);
      if (tipoFiltro !== 'todos') return it.tipo === tipoFiltro;
      return true;
    });
    if (!ehGestor && casaLat && casaLon) {
      return [...filtrados].sort((a, b) => {
        const aMinha = minhas.includes(a.servico) ? 0 : 1;
        const bMinha = minhas.includes(b.servico) ? 0 : 1;
        if (aMinha !== bMinha) return aMinha - bMinha;
        const da = a.lat ? distanciaMetros(casaLat, casaLon, a.lat, a.lon) : 1e9;
        const db = b.lat ? distanciaMetros(casaLat, casaLon, b.lat, b.lon) : 1e9;
        return da - db;
      });
    }
    return filtrados;
  }, [itens, ehGestor, statusFiltro, tipoFiltro, minhas, sessao.cliente.lat, sessao.cliente.lon]);

  return (
    <div className="interna" id="conteudo">
      <div className="triagem-header">
        <div>
          <h1 className="rio-h1">{ehGestor ? 'Eventos e Triagem Humana (CCO · Nível 3)' : 'Alertas da sua Região e Linhas'}</h1>
          <p className="rio-meta">
            {ehGestor ? (
              <>
                Candidatos detectados continuamente (GPS ao vivo) · avaliados pelo Agente de Triagem (Nível 3) · decisão soberana do Verificador Humano gravada em <code>entregas/decisoes.csv</code>
              </>
            ) : (
              <>
                Avisos oficiais homologados pelo CCO · referência de casa: <b>{sessao.cliente.logradouro}, {sessao.cliente.bairro}</b>
              </>
            )}
          </p>
        </div>
        <div className="triagem-header__acoes">
          {monitoramento?.ativo && (
            <span className="triagem-vivo-pill" title="Detector contínuo rodando sobre GPS ao vivo a cada 30s">
              <Radio size={13} /> Ao vivo · ciclo #{monitoramento.ciclos_executados} ({monitoramento.detectados_ao_vivo} novos)
            </span>
          )}
          {ehGestor && (
            <button className="rio-btn rio-btn--primary rio-btn--pequeno" onClick={simularDesvio} disabled={ocupado === 'simular'}>
              <Plus size={14} /> Simular desvio (557)
            </button>
          )}
        </div>
      </div>

      {ehGestor ? (
        <div className="resumo">
          <div className="kpi kpi--verde">
            <span>Concordância IA × Operador</span>
            <strong>{metricas?.taxa_concordancia_pct != null ? `${metricas.taxa_concordancia_pct}%` : '—'}</strong>
            <em>meta Prefeitura: ≥ 85% ({metricas?.decididos ?? 0} decididos)</em>
          </div>
          <div className="kpi kpi--alerta">
            <span>Pendentes de triagem</span>
            <strong>{metricas?.pendentes ?? eventos.length}</strong>
            <em>aguardando decisão humana</em>
          </div>
          <div className="kpi kpi--ciano">
            <span>Avisos homologados</span>
            <strong>{metricas?.homologados_avisar ?? 0}</strong>
            <em>liberados para os passageiros</em>
          </div>
          <div className="kpi kpi--perigo">
            <span>Rejeitados pelo CCO</span>
            <strong>{metricas?.rejeitados ?? 0}</strong>
            <em>falsos positivos ou internos</em>
          </div>
        </div>
      ) : (
        <div className="resumo">
          <div className="kpi kpi--ciano">
            <span>Avisos ativos (CCO)</span>
            <strong>{lista.length}</strong>
            <em>homologados por um gestor</em>
          </div>
          <div className="kpi kpi--verde">
            <span>Sua casa cadastrada</span>
            <strong>{sessao.cliente.bairro}</strong>
            <em>{sessao.cliente.logradouro}</em>
          </div>
          <div className="kpi">
            <span>Suas linhas</span>
            <strong>{minhas.length}</strong>
            <em>{minhas.join(', ') || 'nenhuma selecionada'}</em>
          </div>
        </div>
      )}

      {erro && <p className="triagem-erro">{erro}</p>}

      <div className="filtros">
        {ehGestor && (
          <div className="segmentos" role="group" aria-label="Status da triagem">
            <button aria-pressed={statusFiltro === 'pendentes'} onClick={() => setStatusFiltro('pendentes')}>Pendentes</button>
            <button aria-pressed={statusFiltro === 'homologados'} onClick={() => setStatusFiltro('homologados')}>Homologados</button>
            <button aria-pressed={statusFiltro === 'decididos'} onClick={() => setStatusFiltro('decididos')}>Decididos</button>
            <button aria-pressed={statusFiltro === 'todos'} onClick={() => setStatusFiltro('todos')}>Todos</button>
          </div>
        )}
        <div className="segmentos" role="group" aria-label="Tipo de evento">
          <button aria-pressed={tipoFiltro === 'todos'} onClick={() => setTipoFiltro('todos')}>Todos os tipos</button>
          {!ehGestor && <button aria-pressed={tipoFiltro === 'minhas'} onClick={() => setTipoFiltro('minhas')}>Minhas linhas</button>}
          <button aria-pressed={tipoFiltro === 'desvio'} onClick={() => setTipoFiltro('desvio')}>Desvio</button>
          <button aria-pressed={tipoFiltro === 'buraco'} onClick={() => setTipoFiltro('buraco')}>Buraco</button>
          <button aria-pressed={tipoFiltro === 'atraso'} onClick={() => setTipoFiltro('atraso')}>Atraso</button>
          <button aria-pressed={tipoFiltro === 'viagem_nao_saiu'} onClick={() => setTipoFiltro('viagem_nao_saiu')}>Não saiu</button>
          {ehGestor && <button aria-pressed={tipoFiltro === 'comboio'} onClick={() => setTipoFiltro('comboio')}>Comboio</button>}
        </div>
      </div>

      {carregando ? (
        <p className="vazio" style={{ marginTop: 18 }}>Carregando eventos…</p>
      ) : (
        <div className="triagem-lista">
          {lista.slice(0, 60).map((it) => {
            const textoAtual = rascunhos[it.id_evento] ?? it.texto_final ?? it.texto_sugerido;
            const emAndamento = ocupado === it.id_evento;
            const distCasa = it.lat && sessao.cliente.lat ? distanciaMetros(sessao.cliente.lat, sessao.cliente.lon, it.lat, it.lon) : null;
            const minhaLinha = minhas.includes(it.servico);
            return (
              <article key={it.id_evento} className={`triagem-card${it.decisao_humana ? ' is-decidido' : ''}`}>
                <header className="triagem-card__topo">
                  {it.origem_deteccao === 'ao_vivo' && (
                    <span className="triagem-vivo-badge"><Radio size={11} /> AO VIVO</span>
                  )}
                  <span className={`etiqueta etiqueta--${it.tipo}`}>
                    {it.tipo === 'comboio' ? <Users size={13} /> : <AlertTriangle size={13} />}
                    {ROTULO_TIPO[it.tipo]}
                  </span>
                  <Selo servico={it.servico} cor={cor(it.servico)?.cor ?? '#00508A'} corTexto={cor(it.servico)?.cor_texto} />
                  <strong>{it.ponto_nome || it.stop_id}</strong>
                  <span className="triagem-meta">{it.destino ? `→ ${it.destino}` : ''} · {horaItem(meta, it)}</span>
                  {!ehGestor && minhaLinha && <span className="triagem-status triagem-status--aceitou">Sua linha</span>}
                  {!ehGestor && distCasa !== null && distCasa <= 3000 && (
                    <span className="triagem-casa-badge"><Home size={11} /> A {formataDist(distCasa)} da sua casa</span>
                  )}
                  {ehGestor && (
                    <>
                      <span className={`triagem-rec triagem-rec--${it.recomendacao}`}>
                        IA ({Math.round(it.confianca_triagem * 100)}%): {it.recomendacao === 'avisar' ? 'AVISAR PÚBLICO' : 'NÃO AVISAR (CCO)'}
                      </span>
                      {it.decisao_humana && (
                        <span className={`triagem-status triagem-status--${it.decisao_humana}`}>
                          {it.decisao_humana.toUpperCase()} · {it.operador}
                        </span>
                      )}
                    </>
                  )}
                </header>

                <div className="triagem-card__corpo">
                  {ehGestor ? (
                    <>
                      <p className="triagem-evidencia">
                        <b>Evidência (Nível 2):</b> {it.evidencia}
                      </p>
                      <p className="triagem-justificativa">
                        <b>Avaliação ({it.modelo_triagem}):</b> {it.justificativa}
                      </p>
                      <label className="triagem-label">
                        Texto para o passageiro (editável pelo verificador humano):
                        <textarea
                          className="triagem-texto"
                          rows={2}
                          value={textoAtual}
                          onChange={(e) => setRascunhos((r) => ({ ...r, [it.id_evento]: e.target.value }))}
                          placeholder="Sem aviso ao público (preencha caso deseje forçar um aviso ao ajustar)."
                        />
                      </label>
                    </>
                  ) : (
                    <p className="triagem-justificativa">
                      <b>Aviso oficial ({it.operador || 'CCO'}):</b> {it.texto_final || it.texto_sugerido || it.descricao}
                    </p>
                  )}
                </div>

                <footer className="triagem-acoes">
                  {ehGestor && (
                    <>
                      <button className="rio-btn rio-btn--primary rio-btn--pequeno" disabled={emAndamento} onClick={() => decidir(it, 'aceitou')}>
                        <Check size={14} /> Aceitar IA
                      </button>
                      <button className="rio-btn rio-btn--outline rio-btn--pequeno" disabled={emAndamento} onClick={() => decidir(it, 'ajustou')}>
                        <Edit3 size={14} /> Ajustar e Homologar
                      </button>
                      <button className="rio-btn rio-btn--perigo rio-btn--pequeno" disabled={emAndamento} onClick={() => decidir(it, 'rejeitou')}>
                        <X size={14} /> Rejeitar
                      </button>
                      <button className="rio-btn rio-btn--outline rio-btn--pequeno" disabled={emAndamento} onClick={() => reavaliarIA(it)}>
                        <Sparkles size={14} /> Reavaliar com LLM
                      </button>
                    </>
                  )}
                  <button
                    className="rio-btn rio-btn--outline rio-btn--pequeno"
                    style={{ marginLeft: 'auto' }}
                    onClick={() => verNoMapa(it)}
                    disabled={!it.lon}
                  >
                    <MapPinned size={14} /> Ver no mapa
                  </button>
                </footer>
              </article>
            );
          })}
          {lista.length === 0 && (
            <p className="vazio" style={{ marginTop: 16 }}>
              {ehGestor
                ? 'Nenhum evento encontrado com esse filtro.'
                : 'Nenhum alerta homologado pelo CCO no momento. Use "Simular evento na rota" no Assistente ou homologue um evento como Gestor para vê-lo aqui.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Bairro digitado livremente; a busca cobre todos os bairros do Rio (geocodificação OpenStreetMap). */
function BuscaBairro({ valor, aoEscolher }: { valor: string; aoEscolher: (b: { bairro: string; lat: number; lon: number }) => void }) {
  const [texto, setTexto] = useState(valor);
  const [opcoes, setOpcoes] = useState<{ nome: string; lat: number; lon: number }[]>([]);
  const [estado, setEstadoBusca] = useState<'' | 'buscando' | 'vazio'>('');
  const buscar = async () => {
    const q = texto.trim();
    if (q.length < 2) return;
    setEstadoBusca('buscando');
    try {
      const r = await aoVivo.geocodificar(q);
      setOpcoes(r.slice(0, 5));
      setEstadoBusca(r.length ? '' : 'vazio');
    } catch {
      setOpcoes([]);
      setEstadoBusca('vazio');
    }
  };
  return (
    <div className="campo">
      <label htmlFor="c-bairro">Bairro</label>
      <div style={{ display: 'flex', gap: 6 }}>
        <input id="c-bairro" value={texto} placeholder="Digite o bairro (ex.: Méier)" onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void buscar(); } }} />
        <button type="button" className="rio-btn rio-btn--outline rio-btn--pequeno" onClick={() => void buscar()}>{estado === 'buscando' ? 'Buscando…' : 'Buscar'}</button>
      </div>
      {estado === 'vazio' && <small style={{ color: '#A1281C' }}>Bairro não encontrado no Rio de Janeiro.</small>}
      {opcoes.length > 0 && (
        <div className="sugestoes" role="listbox">
          {opcoes.map((o, i) => (
            <button type="button" key={i} onClick={() => { const nome = o.nome.split(',')[0]; setTexto(nome); setOpcoes([]); aoEscolher({ bairro: nome, lat: o.lat, lon: o.lon }); }}>
              {o.nome.split(',').slice(0, 3).join(',')}
            </button>
          ))}
        </div>
      )}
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
    try {
      const uid = localStorage.getItem('mobilidade-usuario-id') || 'anonimo';
      void api.salvarPerfilAgente(uid, {
        nome: c.nome,
        celular: c.celular,
        bairro: c.bairro,
        logradouro: c.logradouro,
        casa_lat: c.lat,
        casa_lon: c.lon,
        linhas_preferidas: c.linhas,
        horario_ida: c.horarioIda,
        horario_volta: c.horarioVolta,
        receber_whatsapp: c.alertasWhatsapp,
        acessibilidade: c.acessibilidade,
      });
    } catch {
      /* ignora se localStorage indisponível */
    }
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
          <BuscaBairro valor={c.bairro} aoEscolher={(b) => mudar(b)} />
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
