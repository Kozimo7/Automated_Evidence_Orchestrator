import { useState, useEffect } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { getServiceHealth } from '../api/client';
import { useTheme } from './ThemeContext';
import {
  IconOverview,
  IconVault,
  IconOrchestrator,
  IconQueue,
  IconAdmin,
  IconSun,
  IconMoon,
  IconMenu,
  IconClose,
} from './Icons';
import './Sidebar.css';

const NAV_ITEMS = [
  { path: '/', label: 'Overview', Icon: IconOverview },
  { path: '/files', label: 'Evidence Vault', Icon: IconVault },
  { path: '/orchestrator', label: 'Orchestrator', Icon: IconOrchestrator },
  { path: '/processing', label: 'Processing Queue', Icon: IconQueue },
  { path: '/admin', label: 'System Admin', Icon: IconAdmin },
];

export default function Sidebar() {
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [health, setHealth] = useState({ state: 'checking', healthy: 0, total: 0 });

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let active = true;

    async function probe() {
      try {
        const res = await getServiceHealth();
        if (!active) return;
        const entries = Object.values(res.services || {});
        const total = entries.length;
        const healthy = entries.filter((s) => s.status === 'healthy').length;
        if (total === 0) {
          setHealth({ state: 'offline', healthy: 0, total: 0 });
        } else if (healthy === total) {
          setHealth({ state: 'healthy', healthy, total });
        } else {
          setHealth({ state: 'degraded', healthy, total });
        }
      } catch {
        if (active) setHealth({ state: 'offline', healthy: 0, total: 0 });
      }
    }

    probe();
    const interval = setInterval(probe, 15000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const healthLabel =
    health.state === 'checking'
      ? 'Checking services...'
      : health.state === 'offline'
        ? 'API Unreachable'
        : `${health.healthy}/${health.total} Services Up`;

  return (
    <>
      {/* Mobile / Tablet Top Header */}
      <header className="mobile-header">
        <div className="mobile-brand">
          <span className="brand-signal-bar" aria-hidden="true" />
          <span className="mobile-brand-name">Evidence Orchestrator</span>
        </div>
        <div className="mobile-header-actions">
          <button
            type="button"
            className="rail-icon-btn"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <IconSun size={16} /> : <IconMoon size={16} />}
          </button>
          <button
            type="button"
            className="rail-icon-btn"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileOpen ? <IconClose size={18} /> : <IconMenu size={18} />}
          </button>
        </div>
      </header>

      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`} aria-label="Primary navigation">
        <div className="sidebar-brand">
          <span className="brand-signal-bar" aria-hidden="true" />
          <div className="brand-copy">
            <span className="brand-title">Evidence Orchestrator</span>
            <span className="brand-sub mono">LOCAL PIPELINE</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map(({ path, label, Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'sidebar-link-active' : ''}`
              }
            >
              <Icon size={16} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="theme-toggle-btn"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to daylight light mode' : 'Switch to station dark mode'}
          >
            {theme === 'dark' ? <IconSun size={15} /> : <IconMoon size={15} />}
            <span>{theme === 'dark' ? 'Daylight Mode' : 'Dark Mode'}</span>
          </button>

          <Link
            to="/admin"
            className={`sidebar-health health-${health.state}`}
            title="View live infrastructure health in System Admin"
          >
            <span className="health-beacon" aria-hidden="true" />
            <span className="mono">{healthLabel}</span>
          </Link>
        </div>
      </aside>
    </>
  );
}
