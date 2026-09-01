import { Routes, Route, NavLink, Link, useLocation } from 'react-router-dom';
import { useIsFetching } from '@tanstack/react-query';
import Dashboard from './pages/Dashboard';
import ServiceExplorer from './pages/ServiceExplorer';
import ServiceDetail from './pages/ServiceDetail';
import GraphExplorer from './pages/GraphExplorer';
import AIAssistant from './pages/AIAssistant';
import ImpactAnalysis from './pages/ImpactAnalysis';
import Architecture from './pages/Architecture';
import Traceability from './pages/Traceability';
import ConnectorsAdmin from './pages/ConnectorsAdmin';
import Admin from './pages/Admin';
import { ErrorBoundary } from './components/ErrorBoundary';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: '▣' },
  { to: '/services', label: 'Services', icon: '◈' },
  { to: '/graph', label: 'Engineering Graph', icon: '◎' },
  { to: '/chat', label: 'AI Assistant', icon: '◐' },
  { to: '/impact', label: 'Impact Analysis', icon: '✦' },
  { to: '/architecture', label: 'Architecture', icon: '⬡' },
  { to: '/traceability', label: 'Traceability', icon: '↳' },
  { to: '/connectors', label: 'Connectors', icon: '⚙' },
  { to: '/admin', label: 'Admin', icon: '▣' },
];

function GlobalLoadingBar() {
  const fetching = useIsFetching();
  if (!fetching) return null;
  return <div className="fixed top-0 left-0 right-0 h-0.5 bg-blue-500 z-50 animate-pulse" />;
}

function NotFound() {
  return (
    <div className="p-8 space-y-3">
      <h2 className="text-xl font-semibold text-red-400">Page Not Found</h2>
      <p className="text-gray-400 text-sm">This page doesn't exist or the URL is incorrect.</p>
      <Link to="/" className="text-blue-400 hover:underline text-sm">← Back to Dashboard</Link>
    </div>
  );
}

export default function App() {
  const location = useLocation();
  return (
    <div className="app-shell flex h-screen text-gray-100">
      <GlobalLoadingBar />
      <aside className="sidebar w-64 flex flex-col">
        <div className="p-5 border-b border-white/5">
          <div className="flex items-center gap-3">
            <div className="brand-mark flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/15 text-base font-semibold text-blue-300 ring-1 ring-blue-500/30">
              G
            </div>
            <div>
              <h1 className="text-xl font-semibold text-white">GraphForge AI</h1>
              <p className="text-[10px] uppercase tracking-[0.18em] text-slate-400">Engineering Intelligence</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1.5">
          {NAV_ITEMS.map(({ to, label, icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `nav-item flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all ${
                  isActive
                    ? 'bg-blue-500/15 text-white ring-1 ring-blue-500/30 shadow-[0_0_0_1px_rgba(59,130,246,0.1)]'
                    : 'text-slate-400 hover:text-white hover:bg-white/3'
                }`
              }
            >
              <span className="text-base leading-none opacity-90">{icon}</span>
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-white/5 text-[11px] text-slate-500 space-y-1">
          <div className="flex items-center justify-between text-slate-400">
            <span>Platform</span>
            <span className="status-dot" />
          </div>
          <p className="font-mono">v1.0.0-mvp</p>
          <p>TechCon 2026 · Coforge</p>
        </div>
      </aside>

      <main className="main-panel flex-1 overflow-auto">
        <header className="topbar sticky top-0 z-20 border-b border-white/5 bg-slate-950/75 backdrop-blur-xl">
          <div className="flex items-center justify-between px-6 py-3.5">
            <div className="flex items-center gap-3 text-slate-300">
              <button type="button" className="rounded-lg border border-white/10 bg-white/3 px-2 py-1 text-xs text-slate-300">
                Overview
              </button>
              <span className="text-xs uppercase tracking-[0.2em] text-slate-500">Engineering Knowledge Graph</span>
            </div>
            <div className="flex items-center gap-3">
              <button type="button" className="icon-btn" aria-label="Search">⌕</button>
              <button type="button" className="icon-btn" aria-label="Status">◌</button>
              <button type="button" className="icon-btn" aria-label="Bookmarks">⚑</button>
              <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/3 px-2 py-1.5 text-xs text-slate-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-blue-400 to-indigo-600 text-[10px] font-semibold">
                  SS
                </span>
                <span>Satish</span>
              </div>
            </div>
          </div>
        </header>

        <div key={location.pathname} className="route-transition p-5 md:p-7">
          <ErrorBoundary>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/services" element={<ServiceExplorer />} />
              <Route path="/services/*" element={<ServiceDetail />} />
              <Route path="/graph" element={<GraphExplorer />} />
              <Route path="/chat" element={<AIAssistant />} />
              <Route path="/impact" element={<ImpactAnalysis />} />
              <Route path="/architecture" element={<Architecture />} />
              <Route path="/traceability" element={<Traceability />} />
              <Route path="/connectors" element={<ConnectorsAdmin />} />
              <Route path="/admin" element={<Admin />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </ErrorBoundary>
        </div>
      </main>
    </div>
  );
}
