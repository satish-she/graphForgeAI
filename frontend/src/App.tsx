import { Routes, Route, NavLink, Link } from 'react-router-dom';
import { useIsFetching } from '@tanstack/react-query';
import Dashboard from './pages/Dashboard';
import ServiceExplorer from './pages/ServiceExplorer';
import ServiceDetail from './pages/ServiceDetail';
import GraphExplorer from './pages/GraphExplorer';
import AIAssistant from './pages/AIAssistant';
import Architecture from './pages/Architecture';
import Admin from './pages/Admin';
import { ErrorBoundary } from './components/ErrorBoundary';

const NAV_ITEMS = [
  { to: '/',             label: 'Dashboard',       icon: '▦' },
  { to: '/services',    label: 'Services',         icon: '◈' },
  { to: '/graph',       label: 'Graph Explorer',   icon: '◎' },
  { to: '/chat',        label: 'AI Assistant',     icon: '◐' },
  { to: '/architecture',label: 'Architecture',     icon: '⬡' },
  { to: '/admin',       label: 'Admin',            icon: '⚙' },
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
  return (
    <div className="flex h-screen bg-gray-950 text-gray-100">
      <GlobalLoadingBar />
      <aside className="w-56 bg-gray-900 border-r border-gray-800 flex flex-col">
        <div className="p-4 border-b border-gray-800">
          <h1 className="text-blue-400 font-bold text-lg tracking-tight">GraphForge AI</h1>
          <p className="text-gray-500 text-xs mt-0.5">Engineering Brain</p>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map(({ to, label, icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-2 px-3 py-2 rounded text-sm transition-colors ${
                  isActive ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white hover:bg-gray-800'
                }`
              }
            >
              <span className="text-base leading-none opacity-80">{icon}</span>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="p-3 border-t border-gray-800 text-xs text-gray-600 space-y-0.5">
          <p className="font-mono">v1.0.0-mvp</p>
          <p>TechCon 2026 · Coforge</p>
        </div>
      </aside>
      <main className="flex-1 overflow-auto">
        <ErrorBoundary>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/services" element={<ServiceExplorer />} />
            <Route path="/services/:id" element={<ServiceDetail />} />
            <Route path="/graph" element={<GraphExplorer />} />
            <Route path="/chat" element={<AIAssistant />} />
            <Route path="/architecture" element={<Architecture />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </ErrorBoundary>
      </main>
    </div>
  );
}
