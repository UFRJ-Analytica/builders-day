import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

/** Controles -A / +A da top bar: escalam a fonte base do app. */
function useEscala() {
  const [escala, setEscala] = useState(() => Number(localStorage.getItem('rio.escala')) || 1);
  useEffect(() => {
    document.documentElement.style.setProperty('--escala', String(escala));
    localStorage.setItem('rio.escala', String(escala));
  }, [escala]);
  return (d: number) => setEscala((e) => Math.min(1.3, Math.max(0.85, Math.round((e + d) * 100) / 100)));
}

export function TopBar({ direita }: { direita?: ReactNode }) {
  const ajustar = useEscala();
  return (
    <nav className="rio-topbar" aria-label="Barra da Prefeitura">
      <a className="rio-topbar__brand" href="https://prefeitura.rio" target="_blank" rel="noreferrer">
        PREFEITURA<span>.RIO</span>
      </a>
      <div className="rio-topbar__meio">
        <button className="rio-topbar__font-ctrl" onClick={() => ajustar(-0.05)} aria-label="Diminuir fonte">-A</button>
        <button className="rio-topbar__font-ctrl" onClick={() => ajustar(0.05)} aria-label="Aumentar fonte">+A</button>
      </div>
      <div className="rio-topbar__dir">{direita ?? <a href="https://www.1746.rio" target="_blank" rel="noreferrer">1746</a>}</div>
    </nav>
  );
}

/** Marca textual. O brasão oficial só entra com os arquivos e a autorização da SMTR/IPLANRIO. */
export function Marca() {
  return (
    <Link to="/" className="rio-marca" aria-label="Prefeitura Rio — início">
      <small>Prefeitura</small>
      <strong>RIO</strong>
    </Link>
  );
}

export function Header() {
  return (
    <header className="rio-header">
      <div className="rio-header__inner">
        <Marca />
        <span className="rio-header__section">Transportes</span>
        <nav className="rio-nav" aria-label="Seções">
          <Link to="/">Monitor da Mobilidade</Link>
          <a href="https://transportes.prefeitura.rio/onibus/" target="_blank" rel="noreferrer">Ônibus</a>
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="rio-footer">
      <div className="rio-footer__grid">
        <div>
          <h4>Secretaria Municipal de Transportes</h4>
          <p>Monitor Inteligente da Mobilidade — Desafio Rio 2025 (Desafio 10). Prova de conceito do Builders Day.</p>
        </div>
        <div>
          <h4>Dados</h4>
          <p>GPS dos ônibus em tempo real: feed GTFS-Realtime da SMTR (<a href="https://dados.mobilidade.rio/gtfs/realtime/onibus/vehicle-positions" target="_blank" rel="noreferrer">dados.mobilidade.rio</a>), atualizado a cada 30 s. Linhas e pontos: GTFS da SMTR. Previsão de chegada: modelo treinado com o histórico de GPS da SMTR.</p>
        </div>
        <div>
          <h4>Mapa</h4>
          <p>Motor gpui-maps (Rust/wasm). Dados do mapa © OpenStreetMap (ODbL), blocos © OpenFreeMap.</p>
        </div>
        <div>
          <h4>Atendimento</h4>
          <p><b>Central 1746</b> — portal e aplicativo da Prefeitura.</p>
        </div>
      </div>
    </footer>
  );
}

export function Pagina({ children }: { children: ReactNode }) {
  return (
    <div className="pagina">
      <TopBar />
      <Header />
      <main id="conteudo" className="rio-container">{children}</main>
      <Footer />
    </div>
  );
}

export function Selo({ servico, cor, corTexto }: { servico: string; cor: string; corTexto?: string }) {
  return <span className="selo" style={{ background: cor, color: corTexto ?? '#fff' }}>{servico}</span>;
}
