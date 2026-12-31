import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ThemeProvider } from './components/ThemeContext';
import { ToastProvider } from './components/ToastContext';
import { InvestigationProvider } from './components/InvestigationContext';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Files from './pages/Files';
import CaseDossier from './pages/CaseDossier';
import EvidenceDetail from './pages/EvidenceDetail';
import Processing from './pages/Processing';
import Orchestrator from './pages/Orchestrator';
import Admin from './pages/Admin';

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <InvestigationProvider>
          <BrowserRouter>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<Dashboard />} />
                <Route path="/files" element={<Files />} />
                <Route path="/files/:id" element={<EvidenceDetail />} />
                <Route path="/dossier" element={<CaseDossier />} />
                <Route path="/processing" element={<Processing />} />
                <Route path="/orchestrator" element={<Orchestrator />} />
                <Route path="/admin" element={<Admin />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </InvestigationProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
