import { useCallback, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import CytoscapeComponent from 'react-cytoscapejs';
import { Maximize2, Network, Search, Waypoints, X } from 'lucide-react';
import { getServices, getServiceDeps, serviceRoutePath } from '../lib/api';
import { Badge, EmptyState, Panel, SectionLabel, Skeleton } from '../components/ui';

function normalizeServiceId(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const serialized = JSON.stringify(value);
  return serialized && serialized !== '{}' && serialized !== '[]' ? serialized : '';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const stylesheet: any[] = [
  {
    selector: 'node',
    style: {
      label: 'data(label)',
      color: '#E2E8F0',
      'font-size': 12,
      'font-weight': 600,
      'text-valign': 'bottom',
      'text-halign': 'center',
      'text-margin-y': 8,
      'text-wrap': 'wrap',
      'text-max-width': '110px',
      'text-background-color': '#020617',
      'text-background-opacity': 0.9,
      'text-background-shape': 'roundrectangle',
      'text-background-padding': '4px',
      'overlay-padding': 6,
      'z-index': 10,
      'transition-property': 'background-color, border-color, border-width, opacity, font-size, text-background-opacity',
      'transition-duration': 180,
    },
  },
  { selector: 'node[type="Service"]',    style: { 'background-color': '#3B82F6', shape: 'roundrectangle', width: 40, height: 40, 'cursor': 'pointer' } },
  { selector: 'node[type="Dependency"]', style: { 'background-color': '#8B5CF6', shape: 'ellipse', width: 30, height: 30, 'cursor': 'pointer', 'border-width': 1, 'border-color': '#C4B5FD' } },
  { selector: 'node[type="API"]',        style: { 'background-color': '#10B981', shape: 'ellipse',         width: 34, height: 34 } },
  { selector: 'node[type="Repository"]', style: { 'background-color': '#8B5CF6', shape: 'diamond',         width: 36, height: 36 } },
  { selector: 'node[type="Team"]',       style: { 'background-color': '#F59E0B', shape: 'hexagon',         width: 36, height: 36 } },
  // Highlighted node when pre-filtered from Architecture page
  { selector: 'node.highlighted',        style: { 'background-color': '#F97316', 'border-color': '#FBBF24', 'border-width': 3 } },
  // Hover interaction: focus the hovered node — bigger, bolder label — dim everything not connected to it
  {
    selector: 'node.focused',
    style: {
      'border-width': 3,
      'border-color': '#60A5FA',
      'font-size': 16,
      'font-weight': 700,
      'text-background-opacity': 1,
      'z-index': 20,
    },
  },
  { selector: '.dimmed',                 style: { opacity: 0.12 } },
  {
    selector: 'edge',
    style: {
      'line-color': '#4B5563',
      'target-arrow-color': '#4B5563',
      'target-arrow-shape': 'triangle',
      'arrow-scale': 0.8,
      'curve-style': 'bezier',
      width: 1.5,
      opacity: 0.85,
      'font-size': 8,
      color: '#94A3B8',
      'text-background-color': '#020617',
      'text-background-opacity': 0.78,
      'text-background-padding': '1px',
      'transition-property': 'line-color, opacity, width',
      'transition-duration': 180,
    },
  },
  // Only surface a text label for high-risk edges — medium/low are conveyed by color + legend,
  // so every edge doesn't compete for label space with the nodes it connects.
  { selector: 'edge[criticality="high"]',   style: { 'line-color': '#EF4444', 'target-arrow-color': '#EF4444', width: 2, label: 'data(criticality)' } },
  { selector: 'edge[criticality="medium"]', style: { 'line-color': '#F59E0B', 'target-arrow-color': '#F59E0B' } },
];

const GRAPH_LAYOUT = {
  name: 'cose',
  animate: true,
  animationDuration: 900,
  fit: true,
  padding: 40,
  nodeRepulsion: 6000,
  idealEdgeLength: 80,
  edgeElasticity: 60,
  nodeOverlap: 20,
  gravity: 0.4,
  componentSpacing: 90,
  numIter: 1500,
};

// Floor on how far the graph can zoom out when fitting — without this, a
// spread-out layout with many nodes fits by shrinking text until it's unreadable.
// Below this zoom the graph is panned/scrolled instead of shrunk further.
const MIN_READABLE_ZOOM = 0.75;

const LEGEND_NODES: { label: string; className: string; hint?: string }[] = [
  { label: 'Service', className: 'bg-blue-500', hint: 'click to open' },
  { label: 'Dependency', className: 'bg-violet-500' },
  { label: 'Highlighted', className: 'bg-orange-500' },
];

const LEGEND_EDGES: { label: string; className: string }[] = [
  { label: 'High risk', className: 'bg-red-500' },
  { label: 'Medium risk', className: 'bg-yellow-500' },
  { label: 'Low risk', className: 'bg-gray-400' },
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
    // Hover a node to trace its direct connections — everything else fades out
    cy.on('mouseover', 'node', (evt: any) => {
      const node = evt.target;
      const neighborhood = node.closedNeighborhood();
      cy.elements().not(neighborhood).addClass('dimmed');
      node.addClass('focused');
      cy.container().style.cursor = 'pointer';
    });
    cy.on('mouseout', 'node', (evt: any) => {
      cy.elements().removeClass('dimmed');
      evt.target.removeClass('focused');
      cy.container().style.cursor = 'default';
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
    <div className="flex flex-col gap-4" style={{ height: 'calc(100vh - 4.5rem)' }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300 ring-1 ring-blue-500/30">
            <Network size={18} />
          </div>
          <div>
            <SectionLabel>Engineering estate</SectionLabel>
            <h2 className="text-2xl font-semibold text-white">Engineering Graph</h2>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!isLoading && (
            <Badge tone="slate">
              {nodeSearch ? `${visibleNodeIds.size} of ${nodeCount}` : nodeCount} services · {edgeCount} dependencies
            </Badge>
          )}
          {highlightId && <Badge tone="amber">Highlighting {highlightId}</Badge>}
          <span className="hidden text-xs text-slate-600 lg:inline">Drag to pan · Scroll to zoom</span>
          <button
            type="button"
            onClick={() => cyRef.current?.fit(undefined, 40)}
            className="icon-btn active:scale-90"
            title="Reset zoom to fit all nodes"
            aria-label="Fit all nodes"
          >
            <Maximize2 size={15} />
          </button>
        </div>
      </div>

      <Panel className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-64">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={nodeSearch}
              onChange={(e) => setNodeSearch(e.target.value)}
              placeholder="Search services in graph..."
              className="w-full rounded-lg border border-white/10 bg-slate-950/60 py-1.5 pl-8 pr-8 text-sm text-white placeholder-slate-500 transition-colors focus:border-blue-500/60 focus:outline-none"
            />
            {nodeSearch && (
              <button
                type="button"
                onClick={() => setNodeSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <select
            value={nodeCategoryFilter}
            onChange={(e) => setNodeCategoryFilter(e.target.value as 'service' | 'dependency' | 'all')}
            className="rounded-lg border border-white/10 bg-slate-950/60 px-3 py-1.5 text-sm text-white transition-colors focus:border-blue-500/60 focus:outline-none"
          >
            <option value="service">Services</option>
            <option value="dependency">Dependencies</option>
            <option value="all">All categories</option>
          </select>

          <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
            {LEGEND_NODES.map((item) => (
              <span key={item.label} className="flex items-center gap-1.5">
                <span className={`inline-block h-2.5 w-2.5 rounded-full ${item.className}`} />
                {item.label}
                {item.hint && <span className="text-slate-600">({item.hint})</span>}
              </span>
            ))}
            <span className="hidden h-4 w-px bg-white/10 sm:inline-block" />
            {LEGEND_EDGES.map((item) => (
              <span key={item.label} className="flex items-center gap-1.5">
                <span className={`inline-block h-0.5 w-3 rounded ${item.className}`} />
                {item.label}
              </span>
            ))}
          </div>
        </div>
      </Panel>

      <Panel className="min-h-0 flex-1 overflow-hidden">
        {isLoading ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 p-8">
            <Skeleton className="h-8 w-8 rounded-full" />
            <div className="w-full max-w-md space-y-2">
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <p className="text-xs text-slate-500">Loading engineering graph…</p>
          </div>
        ) : elements.length > 0 ? (
          <div className="graph-canvas-enter h-full w-full">
            <CytoscapeComponent
              elements={filteredElements}
              stylesheet={stylesheet}
              layout={GRAPH_LAYOUT as never}
              minZoom={MIN_READABLE_ZOOM}
              maxZoom={2.5}
              style={{ width: '100%', height: '100%', cursor: 'default' }}
              cy={handleCyInit}
            />
          </div>
        ) : (
          <EmptyState
            icon={<Waypoints size={24} />}
            title="No graph data yet"
            description="Run a connector sync from the Admin page to populate the engineering graph."
          />
        )}
      </Panel>
    </div>
  );
}
