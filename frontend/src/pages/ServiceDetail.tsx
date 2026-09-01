import { useParams, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { RadarChart, PolarGrid, PolarAngleAxis, Radar, ResponsiveContainer } from 'recharts';
import {
  createServiceOwnership,
  getService,
  getServiceImpact,
  getServiceOwnership,
  removeServiceOwnership,
  serviceRoutePath,
  updateServiceOwnership,
} from '../lib/api';
import { healthGrade, gradeBgClass } from '../lib/health';


export default function ServiceDetail() {
  const params = useParams<{ id?: string; '*': string }>();
  const rawPathId = params['*'] ?? params.id ?? '';
  const id = rawPathId ? decodeURIComponent(rawPathId) : '';

  const { data: svc, isLoading } = useQuery({
    queryKey: ['service', id],
    queryFn: () => getService(id),
    enabled: !!id,
  });

  const { data: impact, isLoading: impactLoading } = useQuery({
    queryKey: ['impact', id],
    queryFn: () => getServiceImpact(id!),
    enabled: !!id,
  });

  const { data: ownership = [] } = useQuery({
    queryKey: ['ownership', id],
    queryFn: () => getServiceOwnership(id!),
    enabled: !!id,
  });

  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerConfidence, setOwnerConfidence] = useState(80);
  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);

  const addOwnerMutation = useMutation({
    mutationFn: () => createServiceOwnership(id, {
      owner_name: ownerName,
      owner_email: ownerEmail || undefined,
      confidence: ownerConfidence,
      evidence: ['Manual assignment'],
    }),
    onSuccess: () => {
      setOwnerName('');
      setOwnerEmail('');
      setOwnerConfidence(80);
      queryClient.invalidateQueries({ queryKey: ['ownership', id] });
      queryClient.invalidateQueries({ queryKey: ['service', id] });
    },
  });

  const updateOwnerMutation = useMutation({
    mutationFn: ({ ownerId, confidence }: { ownerId: string; confidence: number }) =>
      updateServiceOwnership(id, ownerId, { confidence, evidence: ['Manual assignment'] }),
    onSuccess: () => {
      setSelectedOwnerId(null);
      queryClient.invalidateQueries({ queryKey: ['ownership', id] });
      queryClient.invalidateQueries({ queryKey: ['service', id] });
    },
  });

  const removeOwnerMutation = useMutation({
    mutationFn: (ownerId: string) => removeServiceOwnership(id, ownerId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ownership', id] });
      queryClient.invalidateQueries({ queryKey: ['service', id] });
    },
  });

  function copyId() {
    navigator.clipboard.writeText(id ?? '').then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  function shareLink() {
    const url = `${window.location.origin}${serviceRoutePath(id)}`;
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
  const ownershipItems: any[] = Array.isArray(ownership) ? ownership : [];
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
          className="text-xs font-mono text-gray-500 bg-gray-800 hover:bg-gray-700 px-2 py-0.5 rounded border border-gray-700 transition-all active:scale-95 cursor-pointer"
        >
          {copied ? '✓ copied' : id}
        </button>
        <button
          onClick={shareLink}
          title="Copy link to this service"
          className="text-xs text-gray-400 bg-gray-800 hover:bg-gray-700 px-2 py-0.5 rounded border border-gray-700 transition-all active:scale-95 cursor-pointer ml-auto"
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

      {(ownershipItems.length > 0 || owners.length > 0) && (
        <div className="bg-gray-900 rounded-lg border border-gray-800 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-medium">Ownership</h3>
            <span className="text-xs text-gray-500">{ownershipItems.length || owners.length} owner{(ownershipItems.length || owners.length) === 1 ? '' : 's'}</span>
          </div>
          <div className="space-y-3">
            {(ownershipItems.length > 0 ? ownershipItems : owners).map((owner: any, i: number) => {
              const ownerId = owner.id ?? owner.owner?.id ?? owner.owner_id ?? owner.name ?? owner.email ?? `${owner.name ?? 'owner'}-${i}`;
              const ownerNameValue = owner.owner?.name ?? owner.name ?? owner.owner_name ?? owner.owner?.email ?? owner.email ?? 'Owner';
              const ownerConfidenceValue = owner.confidence ?? owner.confidence_score ?? owner.owner?.confidence_score ?? 80;
              const evidence = owner.evidence ?? owner.evidence_sources ?? owner.owner?.evidence_sources ?? [];
              const isSelected = selectedOwnerId === ownerId;
              return (
                <div key={`${ownerId}-${i}`} className="hover-card flex flex-wrap items-center gap-2 rounded-lg border border-gray-800 bg-gray-950/60 px-3 py-2">
                  <span className="text-sm font-medium text-white">{ownerNameValue}</span>
                  <span className="text-xs text-gray-400">{ownerConfidenceValue}/100</span>
                  {evidence.length > 0 && (
                    <span className="text-[10px] uppercase tracking-wide text-gray-500">{Array.isArray(evidence) ? evidence.join(', ') : evidence}</span>
                  )}
                  <div className="ml-auto flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedOwnerId(isSelected ? null : ownerId)}
                      className="text-xs text-blue-300 hover:text-blue-200"
                    >
                      {isSelected ? 'Cancel' : 'Update'}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeOwnerMutation.mutate(ownerId)}
                      className="text-xs text-red-300 hover:text-red-200"
                    >
                      Remove
                    </button>
                  </div>
                  {isSelected && (
                    <div className="w-full flex items-center gap-2 pt-2">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={ownerConfidenceValue}
                        onChange={(e) => updateOwnerMutation.mutate({ ownerId, confidence: Number(e.target.value) })}
                        className="w-32 accent-blue-500"
                      />
                      <span className="text-xs text-gray-400">{ownerConfidenceValue}/100</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="bg-gray-900 rounded-lg border border-gray-800 p-4">
        <h3 className="text-base font-medium mb-3">Add ownership</h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
            placeholder="Owner name"
            className="bg-gray-950 border border-gray-700 rounded px-3 py-2 text-sm text-white"
          />
          <input
            value={ownerEmail}
            onChange={(e) => setOwnerEmail(e.target.value)}
            placeholder="Owner email"
            className="bg-gray-950 border border-gray-700 rounded px-3 py-2 text-sm text-white"
          />
          <div className="flex items-center gap-2 bg-gray-950 border border-gray-700 rounded px-3 py-2 text-sm">
            <span className="text-gray-400">Confidence</span>
            <input
              type="range"
              min={0}
              max={100}
              value={ownerConfidence}
              onChange={(e) => setOwnerConfidence(Number(e.target.value))}
              className="accent-blue-500"
            />
            <span className="text-gray-200 min-w-[3ch] text-right">{ownerConfidence}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!ownerName.trim()) return;
              addOwnerMutation.mutate();
            }}
            disabled={addOwnerMutation.isPending || !ownerName.trim()}
            className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded px-3 py-2 text-sm font-medium text-white transition-all active:scale-95 disabled:active:scale-100"
          >
            {addOwnerMutation.isPending ? 'Saving...' : 'Add owner'}
          </button>
        </div>
      </div>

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
                  <div key={i} className="flex items-center justify-between rounded-lg px-2 py-1 -mx-2 transition-colors hover:bg-white/5">
                    <Link to={serviceRoutePath(d.id ?? d.name ?? '')} className="text-sm text-blue-400 hover:underline">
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
                  <Link key={i} to={serviceRoutePath(u.id ?? u.name ?? '')} className="block rounded-lg px-2 py-1 -mx-2 text-sm text-blue-400 transition-colors hover:bg-white/5 hover:underline">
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
                      to={serviceRoutePath(row.serviceId ?? row.serviceName ?? '')}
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
