import axios from 'axios';

const api = axios.create({ baseURL: '/api/v1' });

// Fetch a demo admin token once and attach it to every subsequent request.
// In local_jwt mode the backend vends this freely; in entra_id mode the
// endpoint returns 404 and we silently skip (UI auth would handle it instead).
(async () => {
  try {
    const { data } = await axios.get('/api/v1/admin/demo-token');
    if (data?.token) {
      api.defaults.headers.common['Authorization'] = `Bearer ${data.token}`;
    }
  } catch {
    // not in demo mode — auth handled elsewhere
  }
})();

export const getDashboard = () => api.get('/dashboard').then((r) => r.data);
export const getServices = (params?: Record<string, string>) =>
  api.get('/services', { params }).then((r) => r.data);
const encodeServiceId = (id: string) => encodeURIComponent(id);
export const getService = (id: string) => api.get(`/services/${encodeServiceId(id)}`).then((r) => r.data);
export const getServiceOwnership = (id: string) => api.get(`/services/${encodeServiceId(id)}/ownership`).then((r) => r.data);
export const getServiceImpact = (id: string) => api.get(`/services/${encodeServiceId(id)}/impact`).then((r) => r.data);
export const getServiceDeps = (id: string) => api.get(`/services/${encodeServiceId(id)}/dependencies`).then((r) => r.data);
export const getServiceHealth = (id: string) => api.get(`/services/${encodeServiceId(id)}/health`).then((r) => r.data);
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
