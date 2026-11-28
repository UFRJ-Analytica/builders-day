import { Navigate, Route, Routes } from 'react-router-dom';
import { Landing } from './pages/Landing';
import { Acesso } from './pages/Acesso';
import { Cadastro } from './pages/Cadastro';
import { AppShell } from './pages/AppShell';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/cliente" element={<Acesso />} />
      <Route path="/cliente/cadastro" element={<Cadastro />} />
      <Route path="/app/:pagina" element={<AppShell />} />
      <Route path="/app" element={<Navigate to="/app/mapa" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
