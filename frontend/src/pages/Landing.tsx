import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, BusFront } from 'lucide-react';
import { Pagina } from '../components/RioChrome';
import { api, type Meta } from '../api';
import { CLIENTE_EXEMPLO, gravarSessao } from '../session';

export function Landing() {
  const nav = useNavigate();
  const [meta, setMeta] = useState<Meta | null>(null);
  useEffect(() => {
    api.meta().then(setMeta).catch(() => undefined);
  }, []);

  const entrarGestor = () => {
    gravarSessao({ papel: 'gestor', convidado: true, cliente: { ...CLIENTE_EXEMPLO, nome: 'Gestão SMTR' } });
    nav('/app/mapa');
  };

  return (
    <Pagina>
      <h1 className="rio-h1">Monitor da Mobilidade</h1>
      <p className="rio-breadcrumb">Início &gt; Transportes &gt; Ônibus &gt; Monitor da Mobilidade</p>
      <p className="rio-lead">
        A operação dos ônibus do Rio em um mapa vivo: onde está cada veículo, quando chega ao seu ponto e onde o serviço
        saiu do planejado. Escolha como você quer entrar.
      </p>

      <div className="perfis">
        <button className="perfil perfil--cliente" onClick={() => nav('/cliente')}>
          <span className="perfil__icone"><BusFront size={32} /></span>
          <span className="perfil__rotulo">Para quem usa o ônibus</span>
          <span className="perfil__titulo">Cliente</span>
          <span className="perfil__texto">
            Acompanhe suas linhas no mapa, veja a chegada do próximo ônibus no seu ponto e receba avisos pelo WhatsApp.
          </span>
          <span className="perfil__cta">Entrar ou criar conta <ArrowRight size={18} /></span>
        </button>
        <button className="perfil perfil--gestor" onClick={entrarGestor}>
          <span className="perfil__icone"><BarChart3 size={32} /></span>
          <span className="perfil__rotulo">Para a SMTR e operadores</span>
          <span className="perfil__titulo">Gestor</span>
          <span className="perfil__texto">
            Frota inteira em tempo real, indicadores por linha e os eventos da operação — comboios e buracos de intervalo.
          </span>
          <span className="perfil__cta">Abrir o painel <ArrowRight size={18} /></span>
        </button>
      </div>

      <div className="numeros">
        <div className="numero"><strong>{meta ? meta.linhas : '—'}</strong><span>linhas com traçado do GTFS</span></div>
        <div className="numero"><strong>{meta ? meta.veiculos.toLocaleString('pt-BR') : '—'}</strong><span>veículos com GPS na janela</span></div>
        <div className="numero"><strong>3</strong><span>estilos de mapa, 2D, 3D e globo</span></div>
        <div className="numero"><strong>100%</strong><span>mapa em Rust, rodando no navegador</span></div>
      </div>
    </Pagina>
  );
}
