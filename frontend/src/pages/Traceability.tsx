import { useQuery } from '@tanstack/react-query';
import { getTraceability } from '../lib/api';

export default function Traceability() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['traceability'],
    queryFn: getTraceability,
    staleTime: 0,
  });

  const journey = data?.journey ?? null;
  const repo = data?.repo ?? {};
  const auditQuery = data?.auditQuery ?? 'MATCH (feature:WorkItem)-[:NEXT]->(story:WorkItem)-[:MERGES_TO]->(pr:PullRequest)-[:CONTAINS_COMMIT]->(commit:Commit)-[:IN_REPOSITORY]->(repo:Repository)<-[:HAS_RELEASE]-(release:Release) RETURN *;';

  if (isLoading) {
    return (
      <div className="p-8 space-y-6">
        <h2 className="text-2xl font-semibold">Engineering Traceability</h2>
        <div className="bg-gray-900 rounded-xl border border-gray-800 p-5 animate-pulse space-y-3">
          <div className="h-4 bg-gray-800 rounded w-40" />
          <div className="h-10 bg-gray-800 rounded w-full" />
          <div className="h-10 bg-gray-800 rounded w-full" />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-8">
        <h2 className="text-2xl font-semibold mb-4">Engineering Traceability</h2>
        <div className="bg-red-950 border border-red-800 rounded-lg p-5 text-red-300 text-sm">
          Traceability data unavailable — is the backend running?
        </div>
      </div>
    );
  }

  const steps = journey?.chain ?? [
    { label: 'Feature', title: 'Feature: platform modernization' },
    { label: 'Story', title: 'Story: improve delivery traceability' },
    { label: 'Pull Request', title: 'Pull Request: release pipeline change' },
    { label: 'Commit', title: 'Commit: add traceability metadata' },
    { label: 'Repository', title: 'Repository: graphforge-ai' },
    { label: 'Release', title: 'Release: v1.0.0' },
  ];

  return (
    <div className="p-8 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="soft-label text-xs uppercase tracking-[0.18em]">Delivery intelligence</p>
          <h2 className="mt-2 text-3xl font-semibold text-white">Engineering Traceability</h2>
        </div>
        <div className="rounded-full border border-blue-800 bg-blue-950 text-blue-200 px-3 py-1 text-xs">
          GitHub-backed audit trail
        </div>
      </div>

      <div className="glass-panel rounded-2xl p-5">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <p className="text-xs uppercase tracking-[0.16em] text-slate-400">Repository</p>
            <h3 className="mt-1 text-xl font-semibold text-white">{repo.full_name ?? repo.name ?? 'GraphForge AI'}</h3>
          </div>
          {repo.url && (
            <a href={repo.url} target="_blank" rel="noreferrer" className="text-sm text-blue-400 hover:underline">
              Open repo ↗
            </a>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-6">
          {steps.map((step: any, idx: number) => (
            <div key={`${step.label}-${idx}`} className="rounded-xl border border-white/5 bg-slate-900/60 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-[0.14em] text-slate-500">{step.label}</span>
                {idx < steps.length - 1 && <span className="text-blue-400">→</span>}
              </div>
              <p className="text-sm text-slate-100 leading-relaxed">{step.title}</p>
              {step.tag && <p className="mt-2 text-[11px] text-slate-400">Tag: {step.tag}</p>}
              {step.hash && <p className="mt-2 text-[11px] text-slate-400">SHA: {step.hash}</p>}
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="glass-panel rounded-2xl p-5">
          <h3 className="text-lg font-semibold text-white">Traceability summary</h3>
          <ul className="mt-4 space-y-3 text-sm text-slate-300">
            <li>• Feature intent is traced from design narrative to code delivery.</li>
            <li>• Story-level planning is connected to the PR that was merged.</li>
            <li>• Commit evidence and repository metadata are linked end-to-end.</li>
            <li>• The deployment release closes the audit chain for change accountability.</li>
          </ul>
        </div>

        <div className="glass-panel rounded-2xl p-5">
          <h3 className="text-lg font-semibold text-white">Audit query</h3>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-gray-800 bg-slate-950 p-3 text-xs text-blue-200 whitespace-pre-wrap">{auditQuery}</pre>
        </div>
      </div>
    </div>
  );
}
