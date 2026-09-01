import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts';
import { getDashboard, getArchitectureRisks, getServices, getHealthTrend, serviceRoutePath } from '../lib/api';
import { healthGrade, gradeBgClass, gradeColorClass } from '../lib/health';

interface QuickWin {
  severity: 'high' | 'medium' | 'low';
  icon: string;
  message: string;
  action: string;
  href?: string;
  aiQuery?: string;
}

function buildQuickWins(
  risks: any,
  services: any[],
  ownershipPct: number,
): QuickWin[] {
  const wins: QuickWin[] = [];

  const unownedCount = risks?.unownedServices?.length ?? 0;
  if (unownedCount > 0) {
    wins.push({
      severity: 'high',
      icon: '⚠',
      message: `${unownedCount} service${unownedCount > 1 ? 's have' : ' has'} no owner — assign now`,
      action: 'View unowned',
      href: '/architecture',
    });
  }

  const busFactor1 = services.filter(
    (s) => s.bus_factor_score != null && s.bus_factor_score <= 25,
  );
  if (busFactor1.length > 0) {
    const name = busFactor1[0].name;
    wins.push({
      severity: 'high',
      icon: '🚨',
      message: `${name}${busFactor1.length > 1 ? ` +${busFactor1.length - 1} more` : ''} — bus factor = 1, document before vacation`,
      action: 'Ask AI',
      aiQuery: `What services have a bus factor of 1?`,
    });
  }

  const circularDeps = risks?.circularDependencies ?? [];
  if (circularDeps.length > 0) {
    wins.push({
      severity: 'medium',
      icon: '↺',
      message: `${circularDeps.length} circular dependenc${circularDeps.length > 1 ? 'ies' : 'y'} detected — needs refactor`,
      action: 'View graph',
      href: '/architecture',
    });
  }

  if (ownershipPct < 80 && ownershipPct > 0) {
    wins.push({
      severity: 'medium',
      icon: '👤',
      message: `Ownership coverage at ${ownershipPct}% — below recommended 80%`,
      action: 'View services',
      href: '/services',
    });
  }

  const orphans = risks?.orphanServices ?? [];
  if (orphans.length > 0) {
    wins.push({
      severity: 'low',
      icon: '◌',
      message: `${orphans.length} orphan service${orphans.length > 1 ? 's' : ''} with no dependencies — review for deprecation`,
      action: 'View orphans',
      href: '/architecture',
    });
  }

  return wins.slice(0, 3);
}

export default function Dashboard() {
  const navigate = useNavigate();

  const { data: dash, isLoading, isError: dashError, refetch } = useQuery({
    queryKey: ['dashboard'],
    queryFn: getDashboard,
    staleTime: 0,
  });
  const { data: risks, isError: risksError } = useQuery({
    queryKey: ['architecture-risks'],
    queryFn: getArchitectureRisks,
    staleTime: 0,
  });
  const { data: servicesData } = useQuery({
    queryKey: ['services'],
    queryFn: () => getServices(),
    staleTime: 0,
  });
  const { data: trendData } = useQuery({
    queryKey: ['health-trend'],
    queryFn: getHealthTrend,
    staleTime: 0,
  });
  const trend: { day: string; avg_score: number }[] = Array.isArray(trendData) ? trendData : [];

  if (isLoading) return (
    <div className="p-8 space-y-6">
      <h2 className="text-2xl font-semibold">Engineering Dashboard</h2>
      <div className="grid grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="bg-gray-900 rounded-lg p-5 border border-gray-800 animate-pulse">
            <div className="h-3 bg-gray-800 rounded w-24 mb-3" />
            <div className="h-8 bg-gray-800 rounded w-16" />
          </div>
        ))}
      </div>
    </div>
  );

  if (dashError) return (
    <div className="p-8">
      <h2 className="text-2xl font-semibold mb-4">Engineering Dashboard</h2>
      <div className="bg-red-950 border border-red-800 rounded-lg p-5 text-red-300 text-sm">
        Dashboard data unavailable — is the backend running?{' '}
        Check <span className="font-mono">http://localhost:3000/api/v1/health</span>
      </div>
    </div>
  );

  const ownershipPct = dash?.totalServices
    ? Math.round((dash.ownedServices / dash.totalServices) * 100)
    : 0;

  const services: any[] = servicesData?.data ?? [];
  const scoredServices = services.filter((s) => s.health_score != null);
  const avgHealth = scoredServices.length
    ? Math.round(scoredServices.reduce((sum: number, s: any) => sum + s.health_score, 0) / scoredServices.length)
    : null;
  const avgGrade = healthGrade(avgHealth);

  const quickWins = buildQuickWins(risks, services, ownershipPct);

  function handleQuickWinAction(win: QuickWin) {
    if (win.aiQuery) {
      sessionStorage.setItem('graphforge-ai-prefill', win.aiQuery);
      navigate('/chat');
    } else if (win.href) {
      navigate(win.href);
    }
  }

  return (
    <div className="p-8 space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-semibold">Engineering Dashboard</h2>
        <button
          onClick={() => refetch()}
          className="text-xs text-gray-500 hover:text-white px-3 py-1.5 bg-gray-800 hover:bg-gray-700 rounded border border-gray-700 transition-all active:scale-95"
          title="Refresh dashboard data"
        >
          ↻ Refresh
        </button>
      </div>

      {risksError && (
        <div className="bg-yellow-950 border border-yellow-800 rounded-lg px-4 py-2 text-yellow-300 text-xs">
          Architecture risk data unavailable — architecture metrics may be incomplete.
        </div>
      )}

      <div className="grid grid-cols-4 gap-4">
        <Link to="/services">
          <MetricCard label="Total Services" value={dash?.totalServices ?? 0} clickable />
        </Link>
        <Link to="/services">
          <MetricCard label="Ownership Coverage" value={`${ownershipPct}%`} highlight={ownershipPct < 80} clickable />
        </Link>
        <Link to="/architecture">
          <MetricCard label="Circular Dependencies" value={risksError ? '—' : (risks?.circularDependencies?.length ?? 0)} highlight={!risksError && (risks?.circularDependencies?.length ?? 0) > 0} clickable />
        </Link>
        <Link to="/architecture">
          <MetricCard label="Orphan Services" value={risksError ? '—' : (risks?.orphanServices?.length ?? 0)} highlight={!risksError && (risks?.orphanServices?.length ?? 0) > 0} clickable />
        </Link>
      </div>

      {(avgHealth != null || trend.length > 0) && (
        <div className="bg-gray-900 rounded-lg border border-gray-800 p-5">
          <div className="flex items-center gap-4 mb-4">
            {avgHealth != null && (
              <>
                <div>
                  <p className="text-gray-400 text-sm">Avg Engineering Health</p>
                  <p className="text-3xl font-bold text-white mt-1">{avgHealth}<span className="text-lg text-gray-500">/100</span></p>
                </div>
                {avgGrade && (
                  <span className={`text-lg font-mono font-bold px-3 py-1 rounded ${gradeBgClass(avgGrade)}`}>
                    Grade {avgGrade}
                  </span>
                )}
                <div className="ml-auto text-xs text-gray-500">
                  {scoredServices.length} of {services.length} services scored
                </div>
              </>
            )}
          </div>
          {trend.length > 1 && (
            <div>
              <p className="text-xs text-gray-500 mb-2">28-day health trend</p>
              <ResponsiveContainer width="100%" height={90}>
                <LineChart data={trend} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <XAxis dataKey="day" hide />
                  <YAxis domain={[0, 100]} hide />
                  <Tooltip
                    contentStyle={{ background: '#111827', border: '1px solid #374151', borderRadius: 6, fontSize: 11 }}
                    labelStyle={{ color: '#9CA3AF' }}
                    formatter={(v: number) => [`${v}/100`, 'Avg health']}
                  />
                  <ReferenceLine y={70} stroke="#374151" strokeDasharray="3 3" />
                  <Line
                    type="monotone"
                    dataKey="avg_score"
                    stroke="#3B82F6"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 3, fill: '#3B82F6' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {quickWins.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-3">
            <h3 className="text-lg font-medium">Quick Wins</h3>
            <span className="text-xs text-gray-500 bg-gray-800 px-2 py-0.5 rounded-full">
              {quickWins.length} action{quickWins.length > 1 ? 's' : ''} recommended
            </span>
          </div>
          <div className="space-y-2">
            {quickWins.map((win, i) => (
              <div
                key={i}
                className={`hover-card flex items-center gap-3 rounded-lg border px-4 py-3 ${
                  win.severity === 'high'
                    ? 'bg-red-950/40 border-red-900'
                    : win.severity === 'medium'
                    ? 'bg-yellow-950/30 border-yellow-900/60'
                    : 'bg-gray-900 border-gray-800'
                }`}
              >
                <span className="text-lg w-6 text-center shrink-0">{win.icon}</span>
                <p className="flex-1 text-sm text-gray-200">{win.message}</p>
                <button
                  onClick={() => handleQuickWinAction(win)}
                  className={`text-xs font-medium px-3 py-1.5 rounded transition-all active:scale-95 shrink-0 ${
                    win.severity === 'high'
                      ? 'bg-red-800 hover:bg-red-700 text-red-100'
                      : win.severity === 'medium'
                      ? 'bg-yellow-800/70 hover:bg-yellow-700/70 text-yellow-100'
                      : 'bg-gray-700 hover:bg-gray-600 text-gray-200'
                  }`}
                >
                  {win.action} →
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {risks?.unownedServices?.length > 0 && (
        <section>
          <h3 className="text-lg font-medium mb-3 text-red-400">
            Unowned Services ({risks.unownedServices.length})
          </h3>
          <div className="bg-gray-900 rounded-lg border border-gray-800 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-800">
                <tr>
                  <th className="px-4 py-2 text-left text-gray-400">Service</th>
                  <th className="px-4 py-2 text-left text-gray-400">Health</th>
                </tr>
              </thead>
              <tbody>
                {risks.unownedServices.map((s: any) => {
                  const grade = healthGrade(s.health_score);
                  return (
                    <tr key={s.id} className="group border-t border-gray-800 hover:bg-gray-800/50 transition-colors">
                      <td className="px-4 py-2">
                        <Link to={serviceRoutePath(s.id ?? s.name)} className="text-blue-400 group-hover:text-blue-300 hover:underline">
                          {s.name}
                        </Link>
                      </td>
                      <td className="px-4 py-2">
                        {grade
                          ? <span className={`font-mono font-bold text-xs ${gradeColorClass(grade)}`}>{grade} ({s.health_score})</span>
                          : <span className="text-gray-600">—</span>
                        }
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function MetricCard({ label, value, highlight, clickable }: { label: string; value: string | number; highlight?: boolean; clickable?: boolean }) {
  return (
    <div className={`rounded-lg p-5 border ${clickable ? 'hover-card' : 'transition-colors'} ${
      highlight ? 'border-red-800' : 'border-gray-800'
    } ${clickable ? 'bg-gray-900 hover:border-blue-600 cursor-pointer' : 'bg-gray-900'}`}>
      <p className="text-gray-400 text-sm">{label}</p>
      <p className={`text-3xl font-bold mt-1 ${highlight ? 'text-red-400' : 'text-white'}`}>{value}</p>
    </div>
  );
}
