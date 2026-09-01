import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { getServices, serviceRoutePath } from '../lib/api';
import { healthGrade, gradeColorClass } from '../lib/health';

type SortDir = 'asc' | 'desc' | null;

export default function ServiceExplorer() {
  const [search, setSearch] = useState('');
  const [domainFilter, setDomainFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'service' | 'dependency'>('service');
  const [healthSort, setHealthSort] = useState<SortDir>(null);
  const [searchParams] = useSearchParams();
  const ownerFilter = searchParams.get('owner') ?? '';
  const { data, isLoading, isError } = useQuery({
    queryKey: ['services', search, domainFilter, categoryFilter],
    queryFn: () => {
      const params: Record<string, string> = {
        includeDependencies: categoryFilter === 'all' || categoryFilter === 'dependency' ? 'true' : 'false',
      };
      if (search) params.q = search;
      if (domainFilter) params.domain = domainFilter;
      return getServices(params);
    },
  });

  const allServices: any[] = data?.data ?? [];
  const domains = [...new Set(allServices.map((s) => s.domain).filter(Boolean))].sort();

  const filtered = allServices.filter((s: any) => {
    const isDependency = String(s.service_type ?? (s.is_dependency ? 'dependency' : 'service')).toLowerCase() === 'dependency';
    const matchesCategory = categoryFilter === 'all' || (categoryFilter === 'dependency' ? isDependency : !isDependency);
    const matchesSearch = !search || s.name?.toLowerCase().includes(search.toLowerCase());
    const matchesDomain = !domainFilter || s.domain === domainFilter;
    const matchesOwner = !ownerFilter || (s.owners ?? []).some(
      (o: any) => (o.name ?? '').toLowerCase() === ownerFilter.toLowerCase()
    );
    return matchesCategory && matchesSearch && matchesDomain && matchesOwner;
  });

  const sorted = healthSort
    ? [...filtered].sort((a: any, b: any) => {
        const diff = (a.health_score ?? -1) - (b.health_score ?? -1);
        return healthSort === 'asc' ? diff : -diff;
      })
    : filtered;

  function toggleHealthSort() {
    setHealthSort((prev) => prev === 'asc' ? 'desc' : prev === 'desc' ? null : 'asc');
  }

  const sortIcon = healthSort === 'asc' ? ' ↑' : healthSort === 'desc' ? ' ↓' : ' ⇅';

  return (
    <div className="p-8 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-semibold">Services</h2>
        {!isLoading && !isError && (
          <span className="text-xs text-gray-500">
            {sorted.length} of {allServices.length} service{allServices.length !== 1 ? 's' : ''}
            {(search || domainFilter || ownerFilter) && ' (filtered)'}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search services..."
          className="w-64 bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-sm text-white placeholder-gray-500 transition-colors focus:outline-none focus:border-blue-500"
        />
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | 'service' | 'dependency')}
          className="bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white transition-colors focus:outline-none focus:border-blue-500"
        >
          <option value="service">User/org services</option>
          <option value="dependency">Package dependencies</option>
          <option value="all">All categories</option>
        </select>
        {domains.length > 0 && (
          <select
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value)}
            className="bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
          >
            <option value="">All domains</option>
            {domains.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        )}
        {ownerFilter && (
          <div className="flex items-center gap-2 text-xs text-blue-400 bg-blue-950 border border-blue-800 px-3 py-1.5 rounded">
            Owner: <strong>{ownerFilter}</strong>
            <Link to="/services" className="ml-1 text-gray-400 hover:text-white">✕</Link>
          </div>
        )}
      </div>
      {isLoading ? (
        <div className="bg-gray-900 rounded-lg border border-gray-800 overflow-hidden animate-pulse">
          <div className="bg-gray-800 h-10" />
          {[...Array(6)].map((_, i) => (
            <div key={i} className="flex gap-6 px-4 py-3 border-t border-gray-800">
              <div className="h-3 bg-gray-800 rounded w-32" />
              <div className="h-3 bg-gray-800 rounded w-20" />
              <div className="h-3 bg-gray-800 rounded w-12" />
              <div className="h-3 bg-gray-800 rounded w-16" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className="bg-red-950 border border-red-800 rounded-lg p-5 text-red-300 text-sm">
          Failed to load services — is the backend running?
        </div>
      ) : (
        <div className="bg-gray-900 rounded-lg border border-gray-800 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-800">
              <tr>
                <th className="px-4 py-3 text-left text-gray-400">Name</th>
                <th className="px-4 py-3 text-left text-gray-400">Category</th>
                <th className="px-4 py-3 text-left text-gray-400">Domain</th>
                <th
                  className="px-4 py-3 text-left text-gray-400 cursor-pointer select-none hover:text-white transition-colors"
                  onClick={toggleHealthSort}
                  title="Click to sort by health score"
                >
                  Health{sortIcon}
                </th>
                <th className="px-4 py-3 text-left text-gray-400">Language</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((s: any) => {
                const isDependency = String(s.service_type ?? (s.is_dependency ? 'dependency' : 'service')).toLowerCase() === 'dependency';
                return (
                  <tr key={s.id} className="group border-t border-gray-800 hover:bg-gray-800/50 transition-colors">
                    <td className="px-4 py-3">
                      <Link to={serviceRoutePath(s.id)} className="text-blue-400 group-hover:text-blue-300 hover:underline">
                        {s.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-medium uppercase tracking-wide ${isDependency ? 'bg-violet-950 text-violet-300 border border-violet-800' : 'bg-blue-950 text-blue-300 border border-blue-800'}`}>
                        {isDependency ? 'Dependency' : 'Service'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-400">{s.domain ?? '—'}</td>
                    <td className="px-4 py-3">
                      <HealthBadge score={s.health_score} />
                    </td>
                    <td className="px-4 py-3 text-gray-400">{s.language ?? '—'}</td>
                  </tr>
                );
              })}
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center">
                    {search || domainFilter || ownerFilter ? (
                      <div className="flex flex-col items-center gap-2 text-gray-500">
                        <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                          <circle cx="16" cy="16" r="10" stroke="#4B5563" strokeWidth="2"/>
                          <line x1="23" y1="23" x2="31" y2="31" stroke="#4B5563" strokeWidth="2" strokeLinecap="round"/>
                          <line x1="13" y1="16" x2="19" y2="16" stroke="#4B5563" strokeWidth="2" strokeLinecap="round"/>
                        </svg>
                        <p className="text-sm">No services match your filters</p>
                        <p className="text-xs text-gray-600">Try clearing the search or domain filter</p>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-gray-500">
                        <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
                          <rect x="4" y="10" width="36" height="24" rx="3" stroke="#374151" strokeWidth="2"/>
                          <line x1="4" y1="18" x2="40" y2="18" stroke="#374151" strokeWidth="2"/>
                          <rect x="10" y="23" width="8" height="3" rx="1" fill="#374151"/>
                          <rect x="22" y="23" width="12" height="3" rx="1" fill="#374151"/>
                          <rect x="10" y="29" width="6" height="3" rx="1" fill="#374151"/>
                          <rect x="22" y="29" width="8" height="3" rx="1" fill="#374151"/>
                        </svg>
                        <p className="text-sm">No services indexed yet</p>
                        <p className="text-xs text-gray-600">Run a connector sync from the Admin page to populate the graph</p>
                      </div>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function HealthBadge({ score }: { score?: number }) {
  const grade = healthGrade(score);
  if (!grade) return <span className="text-gray-600">—</span>;
  return (
    <span className={`font-mono font-bold ${gradeColorClass(grade)}`}>
      {grade} ({score})
    </span>
  );
}
