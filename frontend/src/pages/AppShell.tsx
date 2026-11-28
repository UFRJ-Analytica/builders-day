import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, useNavigate, useParams } from 'react-router-dom';
import { CalendarClock, LogOut, Map as MapIcon, MessageCircle, PanelRightClose, Route, Settings, SlidersHorizontal } from 'lucide-react';
import { api, type Evento, type LinhaResumo, type Meta } from '../api';
import { Marca, TopBar } from '../components/RioChrome';
import { MapStage } from '../map/MapStage';
import { Painel } from '../map/Painel';
import { estadoInicial, type AcoesMapa, type EstadoMapa } from '../map/estado';
import { lerSessao, sair, type Sessao } from '../session';
import { Configuracoes, Eventos, Rotas } from './Internas';

const MENU = [
  { id: 'mapa', rotulo: 'Mapa', icone: MapIcon },
  { id: 'rotas', rotulo: 'Rotas', icone: Route },
  { id: 'eventos', rotulo: 'Eventos', icone: CalendarClock },
  { id: 'configuracoes', rotulo: 'Configurações', icone: Settings },
] as const;

const iniciais = (nome: string) => nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');

function obterUsuarioId(): string {
  const chave = 'mobilidade-usuario-id';
  try {
    let id = localStorage.getItem(chave);
    if (!id) {
      id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
      localStorage.setItem(chave, id);
    }
    return id;
  } catch {
    return 'anonimo';
  }
}

export function AppShell() {
  const { pagina = 'mapa' } = useParams();
  const nav = useNavigate();
  const [sessao, setSessao] = useState<Sessao | null>(lerSessao);
  const [estado, setEstadoBruto] = useState<EstadoMapa | null>(() => (sessao ? estadoInicial(sessao) : null));
  const [base, setBase] = useState<{ meta: Meta; resumo: LinhaResumo[]; eventos: Evento[] } | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  /** Painel de configurações do mapa: fechado por padrão, aberto pelo botão sobre o mapa. */
  const [painelAberto, setPainelAberto] = useState(false);
  const acoes = useRef<AcoesMapa | null>(null);

  useEffect(() => {
    Promise.all([api.meta(), api.linhas(), api.eventos()])
      .then(([meta, resumo, eventos]) => setBase({ meta, resumo, eventos }))
      .catch((e) => setFalha(String(e.message ?? e)));
  }, []);

  /* Sincroniza dados de "casa" e preferências da sessão com o backend do Agente. */
  useEffect(() => {
    if (!sessao) return;
    const c = sessao.cliente;
    void api.salvarPerfilAgente(obterUsuarioId(), {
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
  }, [sessao]);

  const setEstado = useCallback((f: (e: EstadoMapa) => EstadoMapa) => setEstadoBruto((e) => (e ? f(e) : e)), []);

  if (!sessao || !estado) return <Navigate to="/" replace />;
  if (!MENU.some((m) => m.id === pagina)) return <Navigate to="/app/mapa" replace />;

  const logout = () => {
    sair();
    nav('/');
  };

  return (
    <div className="app">
      <TopBar direita={<span className="rio-topbar__tag">{sessao.papel === 'gestor' ? 'Painel do gestor' : 'Área do cliente'}</span>} />
      <div className="app__corpo">
        <aside className="lateral">
          <div className="lateral__marca">
            <Marca />
            <p className="lateral__sec"><b>Transportes</b>Monitor da Mobilidade</p>
          </div>
          <nav aria-label="Principal">
            {MENU.map((m) => (
              <NavLink key={m.id} to={`/app/${m.id}`} className={({ isActive }) => (isActive ? 'ativo' : '')} title={m.rotulo}>
                <m.icone size={19} /> <span>{m.rotulo}</span>
              </NavLink>
            ))}
            <a
              href={`/whatsapp/?nome=${encodeURIComponent(sessao.cliente.nome || 'Passageiro')}&uid=${encodeURIComponent(obterUsuarioId())}`}
              target="_blank"
              rel="noreferrer"
              title="Assistente no WhatsApp (simulado)"
            >
              <MessageCircle size={19} /> <span>Assistente</span>
            </a>
          </nav>
          <div className="lateral__pe">
            <div className="lateral__usuario">
              <span className="avatar">{iniciais(sessao.cliente.nome) || 'V'}</span>
              <div><strong>{sessao.cliente.nome}</strong><span>{sessao.papel}</span></div>
            </div>
            <button className="lateral__sair" onClick={logout} title="Sair"><LogOut size={19} /> <span>Sair</span></button>
          </div>
        </aside>

        <div className={`palco${painelAberto && pagina === 'mapa' ? ' palco--painel' : ''}`}>
          {base ? (
            <>
              <MapStage sessao={sessao} meta={base.meta} resumo={base.resumo} eventos={base.eventos} estado={estado} setEstado={setEstado} acoes={acoes} visivel={pagina === 'mapa'} />
              {pagina === 'mapa' && (
                <button className="painel-botao" onClick={() => setPainelAberto((a) => !a)} aria-expanded={painelAberto} aria-controls="painel-mapa">
                  {painelAberto ? <PanelRightClose size={16} /> : <SlidersHorizontal size={16} />} {painelAberto ? 'Fechar' : 'Configurações do mapa'}
                </button>
              )}
              {painelAberto && <Painel sessao={sessao} resumo={base.resumo} estado={estado} setEstado={setEstado} acoes={acoes} />}
              {pagina === 'rotas' && (
                <Rotas resumo={base.resumo} minhas={estado.linhas} verNoMapa={(s) => { nav('/app/mapa'); acoes.current?.focarLinha(s); }} />
              )}
              {pagina === 'eventos' && (
                <Eventos
                  sessao={sessao} meta={base.meta} eventos={base.eventos} resumo={base.resumo} minhas={estado.linhas}
                  verNoMapa={(e) => {
                    nav('/app/mapa');
                    setEstado((a) => ({ ...a, modo: 'linhas', linhas: a.linhas.includes(e.servico) ? a.linhas : [...a.linhas, e.servico] }));
                    acoes.current?.irPara(e.lon, e.lat, 15.2);
                  }}
                />
              )}
              {pagina === 'configuracoes' && <Configuracoes sessao={sessao} aoSalvar={setSessao} />}
            </>
          ) : (
            <div className="carregando" role="status">
              <div>
                <strong>{falha ? 'Sem conexão com o servidor do mapa' : 'Carregando'}</strong>
                <p>{falha ?? 'Buscando linhas e indicadores…'}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
