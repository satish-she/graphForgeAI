import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  Copy,
  ExternalLink,
  GitCommit,
  GitPullRequest,
  Layers,
  Lightbulb,
  ListChecks,
  Rocket,
} from 'lucide-react';
import { getTraceability } from '../lib/api';
import { Badge, Panel, SectionLabel, Skeleton } from '../components/ui';

const STEP_ICONS: Record<string, typeof Lightbulb> = {
  Feature: Lightbulb,
  Story: ListChecks,
  'Pull Request': GitPullRequest,
  Commit: GitCommit,
  Repository: Layers,
  Release: Rocket,
};

export default function Traceability() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['traceability'],
    queryFn: getTraceability,
    staleTime: 0,
  });
  const [copied, setCopied] = useState(false);

  const journey = data?.journey ?? null;
  const repo = data?.repo ?? {};
  const auditQuery = data?.auditQuery ?? 'No query available.';

  if (isLoading) {
    return (
      <div className="space-y-6">
        <h2 className="text-2xl font-semibold text-white">Engineering Traceability</h2>
        <Panel className="space-y-3 p-5">
          <Skeleton className="h-4 w-40" />
          <div className="grid gap-3 md:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </div>
        </Panel>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Engineering Traceability</h2>
        <div className="rounded-xl border border-red-800 bg-red-950/60 p-5 text-sm text-red-300">
          Traceability data unavailable — is the backend running?
        </div>
      </div>
    );
  }

  // The backend only reports source: 'graph' when it found a real chain in Neo4j;
  // otherwise it falls back to a live public GitHub repo (still real data, just not ours).
  const usingPublicExample = data?.source === 'public-github';
  const steps = journey?.chain ?? [
    { label: 'Feature', title: 'Feature: platform modernization' },
    { label: 'Story', title: 'Story: improve delivery traceability' },
    { label: 'Pull Request', title: 'Pull Request: release pipeline change' },
    { label: 'Commit', title: 'Commit: add traceability metadata' },
    { label: 'Repository', title: 'Repository: graphforge-ai' },
    { label: 'Release', title: 'Release: v1.0.0' },
  ];

  async function copyQuery() {
    try {
      await navigator.clipboard.writeText(auditQuery);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable — ignore
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300 ring-1 ring-blue-500/30">
            <Layers size={18} />
          </div>
          <div>
            <SectionLabel>Delivery intelligence</SectionLabel>
            <h2 className="text-2xl font-semibold text-white">Engineering Traceability</h2>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {usingPublicExample && <Badge tone="amber">Public GitHub example</Badge>}
          <Badge tone="blue">{usingPublicExample ? 'Live GitHub audit trail' : 'Graph-sourced audit trail'}</Badge>
        </div>
      </div>

      <Panel className="p-5">
        <div className="mb-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.16em] text-slate-400">Repository</p>
            <h3 className="mt-1 text-xl font-semibold text-white">{repo.full_name ?? repo.name ?? 'GraphForge AI'}</h3>
          </div>
          {repo.url && (
            <a href={repo.url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-sm text-blue-400 hover:text-blue-300 hover:underline">
              Open repo <ExternalLink size={13} />
            </a>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-6">
          {steps.map((step: any, idx: number) => {
            const Icon = STEP_ICONS[step.label] ?? Layers;
            return (
              <div key={`${step.label}-${idx}`} className="relative rounded-xl border border-white/10 bg-slate-900/60 p-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-500/40 hover:shadow-lg hover:shadow-blue-950/40">
                <div className="mb-2 flex items-center gap-2">
                  <div className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-500/15 text-blue-300">
                    <Icon size={13} />
                  </div>
                  <span className="text-[10px] uppercase tracking-[0.14em] text-slate-500">{step.label}</span>
                </div>
                {step.url ? (
                  <a href={step.url} target="_blank" rel="noreferrer" className="text-sm leading-relaxed text-blue-300 hover:underline">
                    {step.title}
                  </a>
                ) : (
                  <p className="text-sm leading-relaxed text-slate-100">{step.title}</p>
                )}
                {step.tag && <p className="mt-2 text-[11px] text-slate-400">Tag: {step.tag}</p>}
                {step.hash && <p className="mt-2 truncate text-[11px] text-slate-400" title={step.hash}>SHA: {step.hash}</p>}
                {idx < steps.length - 1 && (
                  <span className="absolute -right-2.5 top-1/2 hidden -translate-y-1/2 text-blue-400 md:block">→</span>
                )}
              </div>
            );
          })}
        </div>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <Panel className="p-5">
          <h3 className="text-lg font-semibold text-white">Traceability summary</h3>
          <ul className="mt-4 space-y-3 text-sm text-slate-300">
            <li className="flex gap-2"><span className="text-blue-400">•</span> Feature intent is traced from design narrative to code delivery.</li>
            <li className="flex gap-2"><span className="text-blue-400">•</span> Story-level planning is connected to the PR that was merged.</li>
            <li className="flex gap-2"><span className="text-blue-400">•</span> Commit evidence and repository metadata are linked end-to-end.</li>
            <li className="flex gap-2"><span className="text-blue-400">•</span> The deployment release closes the audit chain for change accountability.</li>
          </ul>
        </Panel>

        <Panel className="p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold text-white">{usingPublicExample ? 'Data source' : 'Audit query'}</h3>
            <button
              type="button"
              onClick={copyQuery}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2 py-1 text-xs text-slate-400 transition-all hover:bg-white/5 hover:text-white active:scale-95"
            >
              {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {usingPublicExample
              ? 'This chain has no matching data in the graph yet, so it was built live from the public GitHub API instead.'
              : 'Cypher query used to reconstruct this chain in Neo4j — paste it into Neo4j Browser to see it yourself.'}
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-white/10 bg-slate-950/80 p-3 text-xs leading-relaxed text-blue-200 whitespace-pre-wrap">{auditQuery}</pre>
        </Panel>
      </div>
    </div>
  );
}
