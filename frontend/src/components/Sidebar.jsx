import { NavLink } from 'react-router-dom';
import './Sidebar.css';

const NAV_ITEMS = [
  { path: '/',           label: 'Dashboard',   icon: '⌘' },
  { path: '/files',      label: 'Files',       icon: '📁' },
  { path: '/processing', label: 'Processing',  icon: '⚡' },
  { path: '/orchestrator', label: 'Orchestrator', icon: '◈' },
  { path: '/reports',    label: 'Reports [MOCK]',     icon: '📊' },
  { path: '/admin',      label: 'Admin [MOCK]',       icon: '⚙️' },
];

export default function Sidebar() {
  return (
    <aside className="sidebar">
      {/* Logo */}
      <div className="sidebar-logo">
        <div className="sidebar-logo-icon">◈</div>
        <div className="sidebar-logo-text">
          <span className="sidebar-logo-title">Evidence</span>
          <span className="sidebar-logo-subtitle">Orchestrator</span>
        </div>
      </div>

      {/* Navigation */}
      <nav className="sidebar-nav">
        <div className="sidebar-section-label">Navigation</div>
        {NAV_ITEMS.map(({ path, label, icon }) => (
          <NavLink
            key={path}
            to={path}
            end={path === '/'}
            className={({ isActive }) =>
              `sidebar-link ${isActive ? 'sidebar-link-active' : ''}`
            }
          >
            <span className="sidebar-link-icon">{icon}</span>
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Footer */}
      <div className="sidebar-footer">
        <div className="sidebar-footer-status">
          <span className="sidebar-status-dot"></span>
          <span className="text-sm">System Online</span>
        </div>
        <div className="text-xs text-muted">v0.2.0</div>
      </div>
    </aside>
  );
}
