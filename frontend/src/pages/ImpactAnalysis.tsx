import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getArchitectureRisks, getServices, serviceRoutePath } from '../lib/api';

function RiskPill({ value }: Readonly<{ value: string }>) {
  const normalized = value.toLowerCase();
  const baseClass = 'risk-badge';
  const className = normalized.includes('high')
    ? `${baseClass} risk-high`
    : normalized.includes('medium')
      ? `${baseClass} risk-medium`
      : `${baseClass} risk-low`;

  return <span className={className}>{value}</span>;
}

export default function ImpactAnalysis() {
  const { data: servicesData } = useQuery({
    queryKey: ['services'],
    queryFn: () => getServices(),
    staleTime: 0,
  });

  const { data: risks } = useQuery({
    queryKey: ['architecture-risks'],
    queryFn: getArchitectureRisks,
    staleTime: 0,
  });

  const services = Array.isArray(servicesData?.data) ? servicesData.data : [];
  const criticalServices = services.filter((svc: any) => (svc.health_score ?? 100) < 60 || (svc.bus_factor_score ?? 100) <= 25);
  const circular = risks?.circularDependencies ?? [];
  const unowned = risks?.unownedServices ?? [];
  const orphans = risks?.orphanServices ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="soft-label text-xs uppercase tracking-[0.18em]">Operational intelligence</p>
          <h2 className="mt-2 text-3xl font-semibold text-white">Impact Analysis</h2>
        </div>
        <div className="glass-panel rounded-xl px-4 py-2 text-sm text-slate-300">
          <span className="soft-label text-xs uppercase tracking-[0.14em]">Risk exposure</span>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-2xl font-bold text-orange-300">{Math.max(1, circular.length + unowned.length + orphans.length)}</span>
            <span className="text-slate-400">active concerns</span>
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <div className="kpi-card rounded-2xl p-4">
          <p className="soft-label text-xs uppercase tracking-[0.12em]">Services scanned</p>
          <p className="metric-value mt-3 text-3xl text-white">{services.length}</p>
        </div>
        <div className="kpi-card rounded-2xl p-4">
          <p className="soft-label text-xs uppercase tracking-[0.12em]">Critical services</p>
          <p className="metric-value mt-3 text-3xl text-red-300">{criticalServices.length}</p>
        </div>
        <div className="kpi-card rounded-2xl p-4">
          <p className="soft-label text-xs uppercase tracking-[0.12em]">Circular deps</p>
          <p className="metric-value mt-3 text-3xl text-amber-300">{circular.length}</p>
        </div>
        <div className="kpi-card rounded-2xl p-4">
          <p className="soft-label text-xs uppercase tracking-[0.12em]">Unowned</p>
          <p className="metric-value mt-3 text-3xl text-rose-300">{unowned.length}</p>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.3fr_0.7fr]">
        <div className="glass-panel rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-lg font-semibold text-white">High-risk service hotspots</h3>
            <RiskPill value={criticalServices.length > 3 ? 'High risk' : 'Medium risk'} />
          </div>

          <div className="space-y-3">
            {criticalServices.length > 0 ? criticalServices.slice(0, 6).map((svc: any) => (
              <div key={String(svc.id ?? svc.name ?? 'service')} className="hover-card flex items-center justify-between rounded-xl border border-white/5 bg-slate-900/60 px-3 py-3">
                <div>
                  <Link to={serviceRoutePath(svc.id ?? svc.name)} className="text-sm font-medium text-blue-300 hover:underline">
                    {svc.name}
                  </Link>
                  <div className="mt-1 text-xs text-slate-400">Health {svc.health_score ?? '—'} · Bus factor {svc.bus_factor_score ?? '—'}</div>
                </div>
                <RiskPill value={Number(svc.health_score ?? 50) < 50 ? 'High' : 'Medium'} />
              </div>
            )) : (
              <p className="text-sm text-slate-400">No critical services detected in the current graph snapshot.</p>
            )}
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-5">
          <h3 className="text-lg font-semibold text-white">Risk summary</h3>
          <div className="mt-4 space-y-3">
            <div className="hover-card rounded-xl border border-white/5 bg-slate-900/60 p-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-300">Circular dependencies</span>
                <span className="font-semibold text-amber-300">{circular.length}</span>
              </div>
            </div>
            <div className="hover-card rounded-xl border border-white/5 bg-slate-900/60 p-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-300">Orphan services</span>
                <span className="font-semibold text-slate-200">{orphans.length}</span>
              </div>
            </div>
            <div className="hover-card rounded-xl border border-white/5 bg-slate-900/60 p-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-300">Unowned services</span>
                <span className="font-semibold text-rose-300">{unowned.length}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="glass-panel rounded-2xl p-5">
        <h3 className="text-lg font-semibold text-white">Recommended priority actions</h3>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div className="hover-card rounded-xl border border-red-500/20 bg-red-500/5 p-4">
            <p className="text-xs uppercase tracking-[0.12em] text-red-300">P0</p>
            <p className="mt-2 text-sm text-slate-200">Resolve circular dependency clusters and assign owners to unowned services before the demo.</p>
          </div>
          <div className="hover-card rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
            <p className="text-xs uppercase tracking-[0.12em] text-amber-300">P1</p>
            <p className="mt-2 text-sm text-slate-200">Document single-owner services and add health-guardrails to reduce bus-factor risk.</p>
          </div>
          <div className="hover-card rounded-xl border border-blue-500/20 bg-blue-500/5 p-4">
            <p className="text-xs uppercase tracking-[0.12em] text-blue-300">P2</p>
            <p className="mt-2 text-sm text-slate-200">Track orphaned service retirements and repeated dependency churn in the engineering backlog.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
