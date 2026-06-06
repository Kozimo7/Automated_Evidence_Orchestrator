import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Files from './pages/Files';
import EvidenceDetail from './pages/EvidenceDetail';
import Processing from './pages/Processing';
import Orchestrator from './pages/Orchestrator';
import Reports from './pages/Reports';
import Admin from './pages/Admin';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/files" element={<Files />} />
          <Route path="/files/:id" element={<EvidenceDetail />} />
          <Route path="/processing" element={<Processing />} />
          <Route path="/orchestrator" element={<Orchestrator />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/admin" element={<Admin />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

