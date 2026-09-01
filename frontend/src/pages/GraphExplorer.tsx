import { useCallback, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import CytoscapeComponent from 'react-cytoscapejs';
import { getServices, getServiceDeps, serviceRoutePath } from '../lib/api';

function normalizeServiceId(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const serialized = JSON.stringify(value);
  return serialized && serialized !== '{}' && serialized !== '[]' ? serialized : '';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const stylesheet: any[] = [
  { selector: 'node[type="Service"]',    style: { 'background-color': '#3B82F6', shape: 'roundrectangle', label: 'data(label)', color: '#fff', 'font-size': 10, 'text-valign': 'center', 'text-halign': 'center', 'cursor': 'pointer' } },
  { selector: 'node[type="Dependency"]', style: { 'background-color': '#8B5CF6', shape: 'ellipse', label: 'data(label)', color: '#fff', 'font-size': 9, 'text-valign': 'center', 'text-halign': 'center', 'cursor': 'pointer', 'border-width': 1, 'border-color': '#C4B5FD' } },
  { selector: 'node[type="API"]',        style: { 'background-color': '#10B981', shape: 'ellipse',         label: 'data(label)', color: '#fff', 'font-size': 10 } },
  { selector: 'node[type="Repository"]', style: { 'background-color': '#8B5CF6', shape: 'diamond',         label: 'data(label)', color: '#fff', 'font-size': 10 } },
  { selector: 'node[type="Team"]',       style: { 'background-color': '#F59E0B', shape: 'hexagon',         label: 'data(label)', 'font-size': 10 } },
  // Highlighted node when pre-filtered from Architecture page
  { selector: 'node.highlighted',        style: { 'background-color': '#F97316', 'border-color': '#FBBF24', 'border-width': 3 } },
  {
    selector: 'edge',
    style: {
      'line-color': '#4B5563',
      'target-arrow-color': '#4B5563',
      'target-arrow-shape': 'triangle',
      'curve-style': 'bezier',
      label: 'data(criticality)',
      'font-size': 8,
      color: '#6B7280',
    },
  },
  { selector: 'edge[criticality="high"]',   style: { 'line-color': '#EF4444', 'target-arrow-color': '#EF4444' } },
  { selector: 'edge[criticality="medium"]', style: { 'line-color': '#F59E0B', 'target-arrow-color': '#F59E0B' } },
];

export default function GraphExplorer() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const highlightId = searchParams.get('highlight'); // F20: pre-filter from Architecture page
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cyRef = useRef<any>(null);

  const [nodeCategoryFilter, setNodeCategoryFilter] = useState<'service' | 'dependency' | 'all'>('service');

  const { data: servicesData, isLoading } = useQuery({
    queryKey: ['services', nodeCategoryFilter],
    queryFn: () => getServices({
      includeDependencies: nodeCategoryFilter === 'all' || nodeCategoryFilter === 'dependency' ? 'true' : 'false',
    }),
  });

  const services: Record<string, unknown>[] = servicesData?.data ?? [];

  const { data: graphElements } = useQuery({
    queryKey: ['graph-edges', services.map((s) => normalizeServiceId(s.id)).join(',')],
    queryFn: async () => {
      const nodes = services
        .filter((s) => {
          const isDependency = String(s.service_type ?? (s.is_dependency ? 'dependency' : 'service')).toLowerCase() === 'dependency';
          if (nodeCategoryFilter === 'service') return !isDependency;
          if (nodeCategoryFilter === 'dependency') return isDependency;
          return true;
        })
        .map((s) => {
          const serviceId = normalizeServiceId(s.id);
          const isDependency = String(s.service_type ?? (s.is_dependency ? 'dependency' : 'service')).toLowerCase() === 'dependency';
          return {
            data: {
              id: serviceId,
              label: String(s.name ?? serviceId),
              type: isDependency ? 'Dependency' : 'Service',
              serviceId,
            },
            classes: highlightId && serviceId === highlightId ? 'highlighted' : '',
          };
        }).filter((el) => el.data.id);

      const depResults = await Promise.allSettled(
        services.map((s) => getServiceDeps(normalizeServiceId(s.id)))
      );

      const edges: { data: { id: string; source: string; target: string; criticality: string } }[] = [];
      const seenEdges = new Set<string>();

      depResults.forEach((result, i) => {
        if (result.status !== 'fulfilled') return;
        const srcId = normalizeServiceId(services[i]?.id);
        const downstream: any[] = result.value?.downstream ?? [];
        for (const dep of downstream) {
          if (!dep?.id && !dep?.name) continue;
          const targetId = normalizeServiceId(dep.id ?? dep.name ?? '');
          const edgeId = `${srcId}->${targetId}`;
          if (seenEdges.has(edgeId)) continue;
          seenEdges.add(edgeId);
          edges.push({
            data: { id: edgeId, source: srcId, target: targetId, criticality: String(dep.criticality ?? 'medium') },
          });
        }
      });

      return [...nodes, ...edges];
    },
    enabled: services.length > 0,
  });

  const elements = (graphElements ?? services
    .filter((s) => {
      const isDependency = String(s.service_type ?? (s.is_dependency ? 'dependency' : 'service')).toLowerCase() === 'dependency';
      if (nodeCategoryFilter === 'service') return !isDependency;
      if (nodeCategoryFilter === 'dependency') return isDependency;
      return true;
    })
    .map((s) => {
      const serviceId = normalizeServiceId(s.id);
      const isDependency = String(s.service_type ?? (s.is_dependency ? 'dependency' : 'service')).toLowerCase() === 'dependency';
      return {
        data: { id: serviceId, label: String(s.name ?? serviceId), type: isDependency ? 'Dependency' : 'Service', serviceId },
        classes: highlightId && serviceId === highlightId ? 'highlighted' : '',
      };
    })
  ).filter((el) => el.data.id);

  // F17: tap handler — navigate to ServiceDetail on node click
  const handleCyInit = useCallback((cy: any) => {
    cyRef.current = cy;
    cy.on('tap', 'node', (evt: any) => {
      const node = evt.target;
      const svcId = node.data('serviceId') || node.data('id');
      if (svcId) {
        navigate(serviceRoutePath(svcId));
      }
    });
    // If a node is highlighted (from Architecture page), center and zoom to it
    if (highlightId) {
      setTimeout(() => {
        const highlighted = cy.getElementById(highlightId);
        if (highlighted.length > 0) {
          cy.animate({ fit: { eles: highlighted, padding: 80 }, duration: 600 });
        }
      }, 900); // wait for layout to finish
    }
  }, [navigate, highlightId]);

  const [nodeSearch, setNodeSearch] = useState('');

  if (isLoading) return <div className="p-8 text-gray-400">Loading graph...</div>;

  const allNodes = elements.filter((el) => !('source' in el.data));
  const allEdges = elements.filter((el) => 'source' in el.data);
  const nodeCount = allNodes.length;
  const edgeCount = allEdges.length;

  // Filter nodes by search; always keep edges whose source+target are still visible
  const visibleNodeIds = new Set(
    (nodeSearch.trim()
      ? allNodes.filter((n) => (n.data as any).label?.toLowerCase().includes(nodeSearch.toLowerCase()))
      : allNodes
    ).map((n) => n.data.id)
  );
  const filteredElements = nodeSearch.trim()
    ? [
        ...allNodes.filter((n) => visibleNodeIds.has(n.data.id)),
        ...allEdges.filter((e) => visibleNodeIds.has((e.data as any).source) && visibleNodeIds.has((e.data as any).target)),
      ]
    : elements;

  return (
    <div className="p-8 space-y-4 flex flex-col" style={{ height: 'calc(100vh - 2rem)' }}>
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-semibold">Graph Explorer</h2>
        <div className="flex items-center gap-3">
          {nodeCount > 0 && (
            <span className="text-xs text-gray-500">
              {nodeSearch ? `${visibleNodeIds.size} of ` : ''}{nodeCount} services · {edgeCount} dependencies
              {highlightId && <span className="ml-2 text-orange-400">· highlighting: {highlightId}</span>}
            </span>
          )}
          <button
            type="button"
            onClick={() => cyRef.current?.fit(undefined, 40)}
            className="text-xs px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white rounded border border-gray-700 transition-colors"
            title="Reset zoom to fit all nodes"
          >
            ⊡ Fit all
          </button>
        </div>
      </div>
      <div className="flex items-center gap-4 flex-wrap">
        <input
          value={nodeSearch}
          onChange={(e) => setNodeSearch(e.target.value)}
          placeholder="Search services in graph..."
          className="w-56 bg-gray-900 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
        />
        <select
          value={nodeCategoryFilter}
          onChange={(e) => setNodeCategoryFilter(e.target.value as 'service' | 'dependency' | 'all')}
          className="bg-gray-900 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-blue-500"
        >
          <option value="service">Services</option>
          <option value="dependency">Dependencies</option>
          <option value="all">All categories</option>
        </select>
        {nodeSearch && (
          <button type="button" onClick={() => setNodeSearch('')} className="text-xs text-gray-500 hover:text-gray-300">
            ✕ Clear
          </button>
        )}
        <div className="flex items-center gap-4 text-xs text-gray-500 ml-auto flex-wrap">
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-blue-500 inline-block" /> Service <span className="text-gray-600">(click to open)</span></span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-violet-500 inline-block" /> Dependency</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-orange-500 inline-block" /> Highlighted</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-red-500 inline-block" /> High</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-yellow-500 inline-block" /> Medium</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-gray-400 inline-block" /> Low</span>
        </div>
      </div>
      <div className="flex-1 bg-gray-900 rounded-lg border border-gray-800 overflow-hidden min-h-0">
        {elements.length > 0 ? (
          <CytoscapeComponent
            elements={filteredElements}
            stylesheet={stylesheet}
            layout={{ name: 'cose', animate: true, animationDuration: 800 } as never}
            style={{ width: '100%', height: '100%', cursor: 'default' }}
            cy={handleCyInit}
          />
        ) : (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-gray-500">
            <svg width="56" height="56" viewBox="0 0 64 64" fill="none">
              <circle cx="20" cy="32" r="6" stroke="#374151" strokeWidth="2"/>
              <circle cx="48" cy="18" r="6" stroke="#374151" strokeWidth="2"/>
              <circle cx="48" cy="46" r="6" stroke="#374151" strokeWidth="2"/>
              <line x1="26" y1="30" x2="42" y2="21" stroke="#374151" strokeWidth="1.5"/>
              <line x1="26" y1="34" x2="42" y2="43" stroke="#374151" strokeWidth="1.5"/>
            </svg>
            <p className="text-sm">No graph data yet</p>
            <p className="text-xs text-gray-600">Run a connector sync from the Admin page to populate the graph.</p>
          </div>
        )}
      </div>
    </div>
  );
}
