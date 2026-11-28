import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BusFront, Home, MessageCircle, User } from 'lucide-react';
import { Pagina, Selo } from '../components/RioChrome';
import { api, type LinhaResumo } from '../api';
import { BAIRROS, CLIENTE_EXEMPLO, gravarSessao, type Cliente } from '../session';

export function Cadastro() {
  const nav = useNavigate();
  const [c, setC] = useState<Cliente>(CLIENTE_EXEMPLO);
  const [linhas, setLinhas] = useState<LinhaResumo[]>([]);
  const [busca, setBusca] = useState('');
  useEffect(() => {
    api.linhas().then(setLinhas).catch(() => undefined);
  }, []);

  const campo = <K extends keyof Cliente>(k: K) => ({
    id: k,
    value: c[k] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setC((a) => ({ ...a, [k]: e.target.value })),
  });

  const trocarBairro = (nome: string) => {
    const b = BAIRROS.find((x) => x.bairro === nome)!;
    setC((a) => ({ ...a, bairro: b.bairro, logradouro: b.logradouro, cep: b.cep, lon: b.lon, lat: b.lat, linhas: b.linhas }));
  };

  const alternarLinha = (s: string) =>
    setC((a) => ({ ...a, linhas: a.linhas.includes(s) ? a.linhas.filter((x) => x !== s) : [...a.linhas, s] }));

  const termo = busca.trim().toLowerCase();
  const visiveis = linhas.filter((l) =>
    termo ? l.servico.toLowerCase().includes(termo) || l.nome.toLowerCase().includes(termo) : l.destaque || c.linhas.includes(l.servico),
  ).slice(0, 14);

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    gravarSessao({ papel: 'cliente', convidado: false, cliente: c });
    api.cadastrar(c);
    try {
      const chave = 'mobilidade-usuario-id';
      let uid = localStorage.getItem(chave);
      if (!uid) {
        uid = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
        localStorage.setItem(chave, uid);
      }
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
    nav('/app/mapa');
  };

  return (
    <Pagina>
      <h1 className="rio-h1">Criar conta</h1>
      <p className="rio-breadcrumb"><Link to="/">Início</Link> &gt; <Link to="/cliente">Cliente</Link> &gt; Cadastro</p>
      <form className="cartao" style={{ marginTop: 24, maxWidth: 860 }} onSubmit={enviar}>
        <h2>Seus dados</h2>
        <p>Já deixamos um exemplo preenchido. Ajuste o que quiser e avance para o mapa.</p>

        <div className="secao-form"><User size={16} /> Identificação</div>
        <div className="grade-2">
          <div className="campo"><label htmlFor="nome">Nome completo</label><input {...campo('nome')} required /></div>
          <div className="campo"><label htmlFor="cpf">CPF</label><input {...campo('cpf')} inputMode="numeric" /></div>
          <div className="campo"><label htmlFor="celular">Celular (WhatsApp)</label><input {...campo('celular')} inputMode="tel" required /></div>
          <div className="campo"><label htmlFor="email">E-mail</label><input {...campo('email')} type="email" /></div>
        </div>

        <div className="secao-form"><Home size={16} /> Endereço</div>
        <div className="grade-3">
          <div className="campo">
            <label htmlFor="bairro">Bairro</label>
            <select id="bairro" value={c.bairro} onChange={(e) => trocarBairro(e.target.value)}>
              {BAIRROS.map((b) => <option key={b.bairro}>{b.bairro}</option>)}
            </select>
          </div>
          <div className="campo"><label htmlFor="cep">CEP</label><input {...campo('cep')} inputMode="numeric" /></div>
          <div className="campo"><label htmlFor="numero">Número</label><input {...campo('numero')} /></div>
        </div>
        <div className="grade-2">
          <div className="campo"><label htmlFor="logradouro">Logradouro</label><input {...campo('logradouro')} /></div>
          <div className="campo"><label htmlFor="complemento">Complemento</label><input {...campo('complemento')} /></div>
        </div>

        <div className="secao-form"><BusFront size={16} /> Linhas de ônibus preferenciais</div>
        <div className="campo">
          <label htmlFor="busca-linha">Buscar linha por número ou nome</label>
          <input id="busca-linha" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Ex.: 483, Copacabana, Saens Peña" />
        </div>
        <div className="chips" role="group" aria-label="Linhas preferenciais">
          {visiveis.map((l) => (
            <button type="button" key={l.servico} className="chip" aria-pressed={c.linhas.includes(l.servico)} onClick={() => alternarLinha(l.servico)}>
              <Selo servico={l.servico} cor={l.cor} corTexto={l.cor_texto} /> {l.nome}
            </button>
          ))}
          {visiveis.length === 0 && <span className="vazio">Nenhuma linha encontrada.</span>}
        </div>
        <div className="grade-2" style={{ marginTop: 14 }}>
          <div className="campo"><label htmlFor="horarioIda">Costumo sair de casa às</label><input {...campo('horarioIda')} type="time" /></div>
          <div className="campo"><label htmlFor="horarioVolta">Costumo voltar às</label><input {...campo('horarioVolta')} type="time" /></div>
        </div>

        <div className="secao-form"><MessageCircle size={16} /> Avisos</div>
        <label className="marcar">
          <input type="checkbox" checked={c.alertasWhatsapp} onChange={(e) => setC((a) => ({ ...a, alertasWhatsapp: e.target.checked }))} />
          Quero receber pelo WhatsApp a previsão de chegada e os avisos das minhas linhas.
        </label>
        <label className="marcar">
          <input type="checkbox" checked={c.acessibilidade} onChange={(e) => setC((a) => ({ ...a, acessibilidade: e.target.checked }))} />
          Preciso de veículo com acessibilidade (elevador ou piso baixo).
        </label>

        <div className="acoes">
          <button className="rio-btn rio-btn--primary" type="submit" disabled={c.linhas.length === 0}>Cadastrar e abrir o mapa</button>
          <Link className="rio-btn rio-btn--outline" to="/cliente">Voltar</Link>
        </div>
        <p className="aviso-poc">Prova de conceito: os dados ficam neste navegador e na memória do servidor de demonstração.</p>
      </form>
    </Pagina>
  );
}
