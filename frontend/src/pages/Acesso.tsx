import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BellRing, Clock, LogIn, MapPinned, UserPlus } from 'lucide-react';
import { Pagina } from '../components/RioChrome';
import { CLIENTE_EXEMPLO, gravarSessao, lerSessao } from '../session';

export function Acesso() {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');

  // POC: entrar não confere nada. Quem já se cadastrou neste navegador volta
  // com o próprio perfil; os demais entram como visitante.
  const entrar = (e: React.FormEvent) => {
    e.preventDefault();
    const anterior = lerSessao();
    if (anterior && anterior.papel === 'cliente' && !anterior.convidado) {
      gravarSessao(anterior);
    } else {
      gravarSessao({ papel: 'cliente', convidado: true, cliente: { ...CLIENTE_EXEMPLO, nome: 'Visitante', email: email || CLIENTE_EXEMPLO.email } });
    }
    nav('/app/mapa');
  };

  return (
    <Pagina>
      <h1 className="rio-h1">Área do cliente</h1>
      <p className="rio-breadcrumb"><Link to="/">Início</Link> &gt; Monitor da Mobilidade &gt; Cliente</p>
      <div className="acesso">
        <form className="cartao" onSubmit={entrar}>
          <h2>Entrar</h2>
          <p>Use seu e-mail ou CPF para acompanhar suas linhas.</p>
          <div className="campo">
            <label htmlFor="email">E-mail ou CPF</label>
            <input id="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@exemplo.com.br" autoComplete="username" />
          </div>
          <div className="campo">
            <label htmlFor="senha">Senha</label>
            <input id="senha" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="••••••••" autoComplete="current-password" />
          </div>
          <div className="acoes">
            <button className="rio-btn rio-btn--primary" type="submit"><LogIn size={16} /> Entrar</button>
            <Link className="rio-btn rio-btn--outline" to="/cliente/cadastro"><UserPlus size={16} /> Criar conta</Link>
          </div>
          <p className="aviso-poc">Prova de conceito: o botão Entrar abre o mapa mesmo sem conta.</p>
        </form>

        <div>
          <h2 className="rio-h2" style={{ fontSize: 24, lineHeight: '30px' }}>Com a conta você tem</h2>
          <ul className="beneficios">
            <li><MapPinned size={20} /> <span><b>Suas linhas no mapa</b>, com cada ônibus andando em tempo real e a sua casa marcada.</span></li>
            <li><Clock size={20} /> <span><b>Chegada do próximo ônibus</b> no ponto mais perto do seu endereço.</span></li>
            <li><BellRing size={20} /> <span><b>Avisos pelo WhatsApp</b> quando a sua linha atrasa, forma comboio ou fica sem ônibus.</span></li>
          </ul>
        </div>
      </div>
    </Pagina>
  );
}
