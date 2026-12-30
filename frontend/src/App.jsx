import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ThemeProvider } from './components/ThemeContext';
import { ToastProvider } from './components/ToastContext';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Files from './pages/Files';
import EvidenceDetail from './pages/EvidenceDetail';
import Processing from './pages/Processing';
import Orchestrator from './pages/Orchestrator';
import Admin from './pages/Admin';

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/files" element={<Files />} />
              <Route path="/files/:id" element={<EvidenceDetail />} />
              <Route path="/processing" element={<Processing />} />
              <Route path="/orchestrator" element={<Orchestrator />} />
              <Route path="/admin" element={<Admin />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </ThemeProvider>
  );
}
