import axios from 'axios';

const api = axios.create({ baseURL: '/api/v1' });

let demoTokenPromise: Promise<string | null> | null = null;

async function ensureDemoToken(): Promise<string | null> {
  const currentValue = String(api.defaults.headers.common['Authorization'] ?? '');
  if (currentValue.startsWith('Bearer ')) {
    return currentValue.slice('Bearer '.length);
  }
  if (currentValue) {
    return currentValue;
  }

  if (!demoTokenPromise) {
    demoTokenPromise = axios.get('/api/v1/admin/demo-token')
      .then(({ data }) => {
        const token = data?.token;
        if (token) {
          api.defaults.headers.common['Authorization'] = `Bearer ${token}`;
          return token;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        demoTokenPromise = null;
      });
  }

  return demoTokenPromise;
}

api.interceptors.request.use(async (config) => {
  const targetUrl = String(config.url ?? '');
  if (!targetUrl.includes('/admin/demo-token')) {
    const token = await ensureDemoToken();
    if (token) {
      config.headers = axios.AxiosHeaders.from({
        ...(config.headers ?? {}),
        Authorization: `Bearer ${token}`,
      });
    }
  }

  return config;
});

function normalizeServiceRouteId(id: string | null | undefined): string {
  const raw = String(id ?? '').trim();
  if (!raw) return '';

  const clean = raw
    .replace(/^github:/i, 'github/')
    .replace(/^local:/i, 'local/')
    .replace(/:service$/i, '')
    .replace(/^\//, '')
    .trim();

  return clean.replace(/\/+/g, '/');
}

export function serviceRoutePath(id: string | null | undefined): string {
  const clean = normalizeServiceRouteId(id);
  if (!clean) return '/services';
  return `/services/${clean}`;
}

const toServiceApiPath = (id: string) => encodeURI(normalizeServiceRouteId(id));

export const getDashboard = () => api.get('/dashboard').then((r) => r.data);
export const getServices = (params?: Record<string, string>) =>
  api.get('/services', { params }).then((r) => r.data);
export const getService = (id: string) => api.get(`/services/${toServiceApiPath(id)}`).then((r) => r.data);
export const getServiceOwnership = (id: string) => api.get(`/services/${toServiceApiPath(id)}/ownership`).then((r) => r.data);
export const createServiceOwnership = (id: string, payload: { owner_name: string; owner_email?: string; confidence?: number; evidence?: string[] }) =>
  api.post(`/services/${toServiceApiPath(id)}/ownership`, payload).then((r) => r.data);
export const updateServiceOwnership = (id: string, ownerId: string, payload: { confidence?: number; evidence?: string[] }) =>
  api.patch(`/services/${toServiceApiPath(id)}/ownership/${encodeURIComponent(ownerId)}`, payload).then((r) => r.data);
export const removeServiceOwnership = (id: string, ownerId: string) =>
  api.delete(`/services/${toServiceApiPath(id)}/ownership/${encodeURIComponent(ownerId)}`).then((r) => r.data);
export const getServiceImpact = (id: string) => api.get(`/services/${toServiceApiPath(id)}/impact`).then((r) => r.data);
export const getServiceDeps = (id: string) => api.get(`/services/${toServiceApiPath(id)}/dependencies`).then((r) => r.data);
export const getServiceHealth = (id: string) => api.get(`/services/${toServiceApiPath(id)}/health`).then((r) => r.data);
export const getArchitectureRisks = () => api.get('/architecture/risks').then((r) => r.data);
export const getCircularDeps = () => api.get('/architecture/circular-deps').then((r) => r.data);
export const getOrphans = () => api.get('/architecture/orphans').then((r) => r.data);
export const getTraceability = () => api.get('/traceability').then((r) => r.data);
export const postAIQuery = (query: string, session_id?: string) =>
  api.post('/ai/query', { query, session_id }).then((r) => r.data);
export const getConnectors = () => api.get('/connectors').then((r) => r.data);
export const createConnector = (payload: { name: string; type: string; config: Record<string, string> }) =>
  api.post('/connectors', payload).then((r) => r.data);
export const updateConnector = (id: string, payload: { enabled?: boolean; name?: string; type?: string; config?: Record<string, string>; sync_interval_minutes?: number }) =>
  api.patch(`/connectors/${id}`, payload).then((r) => r.data);
export const deleteConnector = (id: string) => api.delete(`/connectors/${id}`).then((r) => r.data);
export const triggerSync = (id: string, mode = 'incremental') =>
  api.post(`/connectors/${id}/sync`, { mode }).then((r) => r.data);
export const getSyncJobs = (id: string) =>
  api.get(`/connectors/${id}/jobs`).then((r) => r.data);
export const getAuditLog = () => api.get('/admin/audit').then((r) => r.data);
export const getUsers = () => api.get('/admin/users').then((r) => r.data);
export const clearAICache = () => api.post('/ai/cache/clear').then((r) => r.data);
export const getHealthTrend = () => api.get('/services/health/trend').then((r) => r.data);
