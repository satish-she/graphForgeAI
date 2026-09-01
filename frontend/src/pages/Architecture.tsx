import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { getArchitectureRisks, serviceRoutePath } from '../lib/api';

function GraphLink({ id }: Readonly<{ id: string }>) {
  return (
    <Link
      to={`/graph?highlight=${encodeURIComponent(id)}`}
      className="text-xs text-gray-500 hover:text-blue-400 transition-colors ml-2"
      title="View in Graph Explorer"
    >
      ⬡ Graph
    </Link>
  );
}

function AskAIButton({ query }: Readonly<{ query: string }>) {
  const navigate = useNavigate();
  function go() {
    sessionStorage.setItem('graphforge-ai-prefill', query);
    navigate('/chat');
  }
  return (
    <button
      type="button"
      onClick={go}
      className="text-xs text-purple-400 hover:text-purple-300 transition-colors ml-1"
      title="Ask AI about this"
    >
      ◐ Ask AI
    </button>
  );
}

export default function Architecture() {
  const { data, isLoading, isError } = useQuery({ queryKey: ['architecture-risks'], queryFn: getArchitectureRisks });

  if (isLoading) return (
    <div className="p-8 space-y-6">
      <h2 className="text-2xl font-semibold">Architecture Intelligence</h2>
      {Array.from({ length: 3 }, (_, i) => (
        <div key={`architecture-skeleton-${i}`} className="bg-gray-900 rounded-lg border border-gray-800 p-5 animate-pulse">
          <div className="h-4 bg-gray-800 rounded w-48 mb-4" />
          <div className="space-y-2">
            {Array.from({ length: 3 }, (_, j) => <div key={`architecture-line-${i}-${j}`} className="h-3 bg-gray-800 rounded w-full" />)}
          </div>
        </div>
      ))}
    </div>
  );

  if (isError) return (
    <div className="p-8">
      <h2 className="text-2xl font-semibold mb-4">Architecture Intelligence</h2>
      <div className="bg-red-950 border border-red-800 rounded-lg p-5 text-red-300 text-sm">
        Architecture data unavailable — is the backend running?
      </div>
    </div>
  );

  return (
    <div className="p-8 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-2xl font-semibold">Architecture Intelligence</h2>
        <span className="text-xs text-blue-300 bg-blue-950 border border-blue-800 rounded-full px-2.5 py-1">Service view only</span>
      </div>

      <Section title={`Circular Dependencies (${data?.circularDependencies?.length ?? 0})`} danger>
        {(data?.circularDependencies ?? []).map((c: any) => (
          <div key={c.cycle?.join('->') ?? Math.random().toString(36).slice(2)} className="flex items-center justify-between rounded-lg border-b border-gray-800 px-2 -mx-2 py-1.5 transition-colors last:border-0 hover:bg-white/5">
            <span className="text-sm text-red-300 font-mono">{c.cycle?.join(' → ')}</span>
            <AskAIButton query={`Why does this circular dependency exist: ${c.cycle?.join(' → ')}? How should it be resolved?`} />
          </div>
        ))}
        {!data?.circularDependencies?.length && <p className="text-gray-500 text-sm">None detected — dependency graph is acyclic.</p>}
      </Section>

      <Section title={`Orphan Services (${data?.orphanServices?.length ?? 0})`}>
        {(data?.orphanServices ?? []).map((s: any) => (
          <div key={String(s.id ?? s.name ?? Math.random().toString(36).slice(2))} className="flex items-center justify-between rounded-lg border-b border-gray-800 px-2 -mx-2 py-1.5 transition-colors last:border-0 hover:bg-white/5">
            <div className="flex items-center">
              <Link
                to={serviceRoutePath(s.id ?? s.name)}
                className="text-sm text-yellow-300 hover:underline"
              >
                {s.name}
              </Link>
              <GraphLink id={String(s.id ?? s.name)} />
              <AskAIButton query={`What is ${s.name} and why does it have no dependencies?`} />
            </div>
            {s.domain && <span className="text-gray-500 text-xs">{s.domain}</span>}
          </div>
        ))}
        {!data?.orphanServices?.length && <p className="text-gray-500 text-sm">None detected — all services have dependencies.</p>}
      </Section>

      <Section title={`Unowned Services (${data?.unownedServices?.length ?? 0})`} danger>
        {(data?.unownedServices ?? []).map((s: any) => (
          <div key={String(s.id ?? s.name ?? Math.random().toString(36).slice(2))} className="flex items-center justify-between rounded-lg border-b border-gray-800 px-2 -mx-2 py-1.5 transition-colors last:border-0 hover:bg-white/5">
            <div className="flex items-center">
              <Link
                to={serviceRoutePath(s.id ?? s.name)}
                className="text-sm text-red-300 hover:underline"
              >
                {s.name}
              </Link>
              <GraphLink id={String(s.id ?? s.name)} />
              <AskAIButton query={`Who should own ${s.name}? What team is responsible for it based on commit history?`} />
            </div>
            {s.domain && <span className="text-gray-500 text-xs">{s.domain}</span>}
          </div>
        ))}
        {!data?.unownedServices?.length && <p className="text-gray-500 text-sm">None detected — all services have an owner.</p>}
      </Section>
    </div>
  );
}

function Section({ title, children, danger }: Readonly<{ title: string; children: React.ReactNode; danger?: boolean }>) {
  return (
    <div className={`bg-gray-900 rounded-lg border p-5 ${danger ? 'border-red-900' : 'border-gray-800'}`}>
      <h3 className={`text-base font-medium mb-3 ${danger ? 'text-red-400' : 'text-gray-300'}`}>{title}</h3>
      {children}
    </div>
  );
}
