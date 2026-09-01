import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { RadarChart, PolarGrid, PolarAngleAxis, Radar, ResponsiveContainer } from 'recharts';
import { getService, getServiceImpact, getServiceOwnership } from '../lib/api';
import { healthGrade, gradeBgClass } from '../lib/health';


export default function ServiceDetail() {
  const { id } = useParams<{ id: string }>();

  const { data: svc, isLoading } = useQuery({
    queryKey: ['service', id],
    queryFn: () => getService(id!),
    enabled: !!id,
  });

  const { data: impact, isLoading: impactLoading } = useQuery({
    queryKey: ['impact', id],
    queryFn: () => getServiceImpact(id!),
    enabled: !!id,
  });

  const { data: ownership } = useQuery({
    queryKey: ['ownership', id],
    queryFn: () => getServiceOwnership(id!),
    enabled: !!id,
  });

  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  function copyId() {
    navigator.clipboard.writeText(id ?? '').then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  function shareLink() {
    const url = `${window.location.origin}/services/${encodeURIComponent(id ?? '')}`;
    navigator.clipboard.writeText(url).then(() => {
      setShared(true);
      setTimeout(() => setShared(false), 2000);
    });
  }

  if (!id) return <div className="p-8 text-red-400">Invalid service ID</div>;
  if (isLoading) return (
    <div className="p-8 space-y-6 animate-pulse">
      <div className="h-8 bg-gray-800 rounded w-48" />
      <div className="h-4 bg-gray-800 rounded w-24" />
      <div className="bg-gray-900 rounded-lg border border-gray-800 p-6 h-72" />
    </div>
  );
  if (!svc) return <div className="p-8 text-red-400">Service not found</div>;

  // API returns { s: flatObject, owners: [], downstream: [], upstream: [] }
  const props: Record<string, any> = svc.s ?? svc;
  const name: string = props.name ?? id;
  const domain: string = props.domain ?? '—';
  const healthScore: number | null = props.health_score ?? null;
  const grade = healthGrade(healthScore);

  const radarData = healthScore != null
    ? [
        { axis: 'Ownership',   value: props.ownership_score        ?? Math.round(healthScore * 0.30) },
        { axis: 'Docs',        value: props.documentation_score    ?? Math.round(healthScore * 0.20) },
        { axis: 'Dep Risk',    value: props.dependency_risk_score  ?? Math.round(healthScore * 0.20) },
        { axis: 'Bus Factor',  value: props.bus_factor_score       ?? Math.round(healthScore * 0.15) },
        { axis: 'Test Cov',    value: props.test_coverage_score    ?? Math.round(healthScore * 0.15) },
      ]
    : [];

  const owners: any[] = svc.owners ?? [];
  const downstream: any[] = svc.downstream ?? [];
  const upstream: any[] = svc.upstream ?? [];

  return (
    <div className="p-8 space-y-6">
      <div className="flex items-center gap-3 flex-wrap">
        <Link to="/services" className="text-gray-500 hover:text-white text-sm">← Services</Link>
        <span className="text-gray-700">/</span>
        <h2 className="text-2xl font-semibold">{name}</h2>
        {grade && (
          <span className={`text-sm font-mono font-bold px-2 py-0.5 rounded ${gradeBgClass(grade)}`}>
            {grade} · {healthScore}/100
          </span>
        )}
        <button
          onClick={copyId}
          title="Copy service ID"
          className="text-xs font-mono text-gray-500 bg-gray-800 hover:bg-gray-700 px-2 py-0.5 rounded border border-gray-700 transition-colors cursor-pointer"
        >
          {copied ? '✓ copied' : id}
        </button>
        <button
          onClick={shareLink}
          title="Copy link to this service"
          className="text-xs text-gray-400 bg-gray-800 hover:bg-gray-700 px-2 py-0.5 rounded border border-gray-700 transition-colors cursor-pointer ml-auto"
        >
          {shared ? '✓ Link copied' : '⎘ Share'}
        </button>
      </div>

      <div className="flex flex-wrap gap-6 text-sm text-gray-400">
        <span>Domain: <span className="text-gray-200">{domain}</span></span>
        {props.language && <span>Language: <span className="text-gray-200">{props.language}</span></span>}
        {props.visibility && <span>Visibility: <span className="text-gray-200">{props.visibility}</span></span>}
        {owners.length > 0 && (
          <span className="flex items-center gap-1.5 flex-wrap">
            <span>Owners:</span>
            {owners.map((o: any, i: number) => (
              <Link
                key={i}
                to={`/services?owner=${encodeURIComponent(o.name ?? o.email ?? '')}`}
                className="text-blue-400 hover:underline"
              >
                {o.name ?? o.email ?? '—'}
              </Link>
            ))}
          </span>
        )}
      </div>

      {ownership && (
        <div className="flex flex-wrap items-center gap-3">
          {ownership.confidence_level && (
            <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
              ownership.confidence_level === 'HIGH'   ? 'bg-green-900 text-green-300' :
              ownership.confidence_level === 'MEDIUM' ? 'bg-yellow-900 text-yellow-300' :
                                                        'bg-red-900 text-red-300'
            }`}>
              {ownership.confidence_level} ownership confidence
            </span>
          )}
          {ownership.confidence_score != null && (
            <span className="text-xs text-gray-500">{ownership.confidence_score}/100</span>
          )}
          {(ownership.evidence_sources ?? []).map((e: string, i: number) => (
            <span key={i} className="text-xs bg-gray-800 border border-gray-700 px-2 py-0.5 rounded text-gray-400">
              {e}
            </span>
          ))}
        </div>
      )}

      {radarData.length > 0 && (
        <div className="bg-gray-900 rounded-lg border border-gray-800 p-6">
          <h3 className="text-base font-medium mb-4">Engineering Health Score</h3>
          <ResponsiveContainer width="100%" height={260}>
            <RadarChart data={radarData}>
              <PolarGrid stroke="#374151" />
              <PolarAngleAxis dataKey="axis" tick={{ fill: '#9CA3AF', fontSize: 12 }} />
              <Radar dataKey="value" stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.25} />
            </RadarChart>
          </ResponsiveContainer>
        </div>
      )}

      {(downstream.length > 0 || upstream.length > 0) && (
        <div className="grid grid-cols-2 gap-4">
          {downstream.length > 0 && (
            <div className="bg-gray-900 rounded-lg border border-gray-800 p-4">
              <h3 className="text-sm font-medium text-gray-400 mb-2">Depends on ({downstream.length})</h3>
              <div className="space-y-1">
                {downstream.map((d: any, i: number) => (
                  <div key={i} className="flex items-center justify-between">
                    <Link to={`/services/${encodeURIComponent(String(d.id ?? d.name ?? ''))}`} className="text-sm text-blue-400 hover:underline">
                      {d.name}
                    </Link>
                    {d.criticality && (
                      <span className={`text-xs font-mono ${
                        d.criticality === 'high' ? 'text-red-400' :
                        d.criticality === 'medium' ? 'text-yellow-400' : 'text-gray-500'
                      }`}>{d.criticality}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          {upstream.length > 0 && (
            <div className="bg-gray-900 rounded-lg border border-gray-800 p-4">
              <h3 className="text-sm font-medium text-gray-400 mb-2">Used by ({upstream.length})</h3>
              <div className="space-y-1">
                {upstream.map((u: any, i: number) => (
                  <Link key={i} to={`/services/${encodeURIComponent(String(u.id ?? u.name ?? ''))}`} className="block text-sm text-blue-400 hover:underline">
                    {u.name}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {impactLoading && (
        <div className="bg-gray-900 rounded-lg border border-gray-800 p-6 text-gray-500 text-sm animate-pulse">
          Checking downstream impact...
        </div>
      )}

      {!impactLoading && impact && impact.length > 0 && (
        <div className="bg-gray-900 rounded-lg border border-gray-800 p-6">
          <h3 className="text-base font-medium mb-3 text-red-400">
            Impact Analysis — {impact.length} service{impact.length !== 1 ? 's' : ''} affected
          </h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-gray-400 text-left border-b border-gray-800">
                <th className="pb-2">Service</th>
                <th className="pb-2">Depth</th>
                <th className="pb-2">Risk</th>
                <th className="pb-2">Owners</th>
              </tr>
            </thead>
            <tbody>
              {impact.map((row: any, i: number) => (
                <tr key={i} className="border-t border-gray-800 hover:bg-gray-800/40 transition-colors">
                  <td className="py-2">
                    <Link
                      to={`/services/${encodeURIComponent(row.serviceId ?? row.serviceName ?? '')}`}
                      className="text-blue-400 hover:underline"
                    >
                      {row.serviceName}
                    </Link>
                  </td>
                  <td className="py-2 text-gray-400">{row.depth} hop{row.depth !== 1 ? 's' : ''}</td>
                  <td className="py-2">
                    <span className={`text-xs font-mono font-bold ${
                      row.riskLevel === 'HIGH'   ? 'text-red-400' :
                      row.riskLevel === 'MEDIUM' ? 'text-yellow-400' : 'text-green-400'
                    }`}>{row.riskLevel}</span>
                  </td>
                  <td className="py-2 text-gray-400">{row.owners?.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!impactLoading && (!impact || impact.length === 0) && (
        <div className="bg-gray-900 rounded-lg border border-gray-800 p-6 text-gray-500 text-sm">
          No downstream impact detected for this service.
        </div>
      )}
    </div>
  );
}
