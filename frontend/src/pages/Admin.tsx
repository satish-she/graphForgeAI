import { useState, useEffect, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getConnectors, createConnector, getUsers, getAuditLog, triggerSync, getSyncJobs, clearAICache } from '../lib/api';

function relativeTime(ts: string): string {
  const diffMs = Date.now() - new Date(ts).getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffMin < 1440) return `${Math.floor(diffMin / 60)}h ago`;
  return new Date(ts).toLocaleDateString();
}

type SyncState = 'idle' | 'triggering' | 'pending' | 'running' | 'done' | 'warn' | 'failed';

function useSyncStatus(connectorId: string) {
  const [state, setState] = useState<SyncState>('idle');
  const [jobId, setJobId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const queryClient = useQueryClient();

  const trigger = useCallback(async (mode: string) => {
    setState('triggering');
    setMessage('');
    try {
      const job = await triggerSync(connectorId, mode);
      setJobId(job.id);
      setState('pending');
      setMessage('Sync job queued...');
    } catch {
      setState('failed');
      setMessage('Failed to trigger sync.');
    }
  }, [connectorId]);

  // Poll the job status while pending or running
  useEffect(() => {
    if (state !== 'pending' && state !== 'running') return;
    if (!jobId) return;

    const interval = setInterval(async () => {
      try {
        const raw = await getSyncJobs(connectorId);
        const jobs: any[] = Array.isArray(raw) ? raw : (raw as any)?.jobs ?? [];
        const job = jobs.find((j: any) => j.id === jobId);
        if (!job) return;

        if (job.status === 'running') {
          setState('running');
          setMessage('Sync in progress...');
        } else if (job.status === 'completed') {
          setState('done');
          const count = job.entities_synced ?? 0;
          if (count === 0) {
            setState('warn');
            setMessage('Sync complete — 0 entities found. Check connector path in .env or Admin.');
          } else {
            setState('done');
            setMessage(`Sync complete — ${count} entities processed.`);
          }
          queryClient.invalidateQueries({ queryKey: ['connectors'] });
          queryClient.invalidateQueries({ queryKey: ['services'] });
          queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          clearAICache().catch(() => {}); // bust stale AI answers after sync
          clearInterval(interval);
        } else if (job.status === 'failed') {
          setState('failed');
          setMessage(job.error_message ?? 'Sync failed.');
          clearInterval(interval);
        }
      } catch {
        // silently retry on network blip
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [state, jobId, connectorId, queryClient]);

  const reset = useCallback(() => {
    setState('idle');
    setMessage('');
    setJobId(null);
  }, []);

  return { state, message, trigger, reset };
}

function SyncButton({ connectorId }: { connectorId: string }) {
  const { state, message, trigger, reset } = useSyncStatus(connectorId);

  const isActive = state === 'triggering' || state === 'pending' || state === 'running';
  const isDismissable = state === 'done' || state === 'warn' || state === 'failed';

  return (
    <div className="flex items-center gap-3 flex-wrap">
      <button
        onClick={() => isActive ? undefined : trigger('incremental')}
        disabled={isActive}
        className={`text-xs px-3 py-1 rounded font-medium transition-colors ${
          isActive
            ? 'bg-gray-700 text-gray-400 cursor-not-allowed'
            : state === 'done'
            ? 'bg-green-800 text-green-300 hover:bg-green-700'
            : state === 'warn'
            ? 'bg-yellow-900 text-yellow-300 hover:bg-yellow-800'
            : state === 'failed'
            ? 'bg-red-900 text-red-300 hover:bg-red-800'
            : 'bg-blue-700 text-white hover:bg-blue-600'
        }`}
      >
        {isActive ? (
          <span className="flex items-center gap-1.5">
            <SpinnerIcon />
            {state === 'triggering' ? 'Queuing...' : state === 'running' ? 'Running...' : 'Pending...'}
          </span>
        ) : state === 'done' ? 'Done ✓' : state === 'warn' ? 'Warning ⚠' : state === 'failed' ? 'Retry' : 'Sync'}
      </button>

      {message && (
        <span
          className={`text-xs ${
            state === 'done' ? 'text-green-400' :
            state === 'warn' ? 'text-yellow-400' :
            state === 'failed' ? 'text-red-400' : 'text-gray-400'
          }`}
        >
          {message}
          {isDismissable && (
            <button onClick={reset} className="ml-2 text-gray-500 hover:text-gray-300 underline text-xs">
              dismiss
            </button>
          )}
        </span>
      )}
    </div>
  );
}

function SpinnerIcon() {
  return (
    <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
    </svg>
  );
}

function AddConnectorForm({ onAdded }: { onAdded: () => void }) {
  const [name, setName] = useState('');
  const [type, setType] = useState<'local_folder' | 'github'>('local_folder');
  const [path, setPath] = useState('');
  const [org, setOrg] = useState('');
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError('Name is required.'); return; }
    if (type === 'local_folder' && !path.trim()) { setError('Folder path is required.'); return; }
    if (type === 'github' && !org.trim()) { setError('GitHub org or user is required.'); return; }
    setSaving(true);
    setError('');
    try {
      const config: Record<string, string> = type === 'local_folder' ? { path } : { org, ...(token.trim() ? { token } : {}) };
      await createConnector({ name, type, config });
      setName(''); setPath(''); setOrg(''); setToken('');
      onAdded();
    } catch {
      setError('Failed to add connector. Check the API is reachable.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="bg-gray-900 border border-gray-700 rounded-lg p-4 space-y-3">
      <h4 className="text-sm font-medium text-gray-300">Add New Connector</h4>
      <div className="grid grid-cols-2 gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Connector name"
          className="col-span-2 bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value as 'local_folder' | 'github')}
          className="bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:border-blue-500"
        >
          <option value="local_folder">Local Folder</option>
          <option value="github">GitHub Org</option>
        </select>
        {type === 'local_folder' ? (
          <input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="Absolute folder path"
            className="bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
          />
        ) : (
          <>
            <input
              value={org}
              onChange={(e) => setOrg(e.target.value)}
              placeholder="GitHub org or user name (for example: sshewale)"
              className="bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
            />
            <input
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="GitHub token (optional for public repos)"
              type="password"
              className="col-span-2 bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
            />
          </>
        )}
      </div>
      {error && <p className="text-red-400 text-xs">{error}</p>}
      <p className="text-xs text-gray-400">Public GitHub orgs/users work without a token; private repos still need a PAT.</p>
      <button
        type="submit"
        disabled={saving}
        className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded text-sm font-medium transition-colors"
      >
        {saving ? 'Adding...' : 'Add Connector'}
      </button>
    </form>
  );
}

export default function Admin() {
  const queryClient = useQueryClient();
  const { data: connectors, isLoading: connectorsLoading } = useQuery({
    queryKey: ['connectors'],
    queryFn: getConnectors,
  });
  const { data: users, isLoading: usersLoading, error: usersError } = useQuery({
    queryKey: ['users'],
    queryFn: getUsers,
  });
  const { data: auditLog, isLoading: auditLoading, error: auditError } = useQuery({
    queryKey: ['audit'],
    queryFn: getAuditLog,
  });
  const [showAddForm, setShowAddForm] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [syncingAll, setSyncingAll] = useState(false);
  const [auditLimit, setAuditLimit] = useState(20);

  function handleConnectorAdded() {
    queryClient.invalidateQueries({ queryKey: ['connectors'] });
    setShowAddForm(false);
    setSuccessMsg('Connector added successfully. It will appear in the next sync cycle.');
    setTimeout(() => setSuccessMsg(''), 4000);
  }

  async function handleSyncAll() {
    if (syncingAll || !connectors?.length) return;
    setSyncingAll(true);
    try {
      await Promise.all((connectors as any[]).map((c: any) => triggerSync(c.id, 'full')));
      setSuccessMsg(`Sync triggered for all ${connectors.length} connector${connectors.length !== 1 ? 's' : ''}.`);
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch {
      setSuccessMsg('Failed to trigger sync on one or more connectors.');
      setTimeout(() => setSuccessMsg(''), 5000);
    } finally {
      setSyncingAll(false);
    }
  }

  return (
    <div className="p-8 space-y-8">
      <h2 className="text-2xl font-semibold">Admin</h2>

      {/* Connectors */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-medium">Connectors</h3>
          <div className="flex items-center gap-2">
            <button
              onClick={handleSyncAll}
              disabled={syncingAll || !connectors?.length}
              className="text-xs px-3 py-1.5 bg-blue-700 hover:bg-blue-600 disabled:opacity-50 text-white rounded border border-blue-600 transition-colors"
            >
              {syncingAll ? '↻ Syncing...' : '↺ Sync All'}
            </button>
            <button
              onClick={() => setShowAddForm((v) => !v)}
              className="text-xs px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded border border-gray-700 transition-colors"
            >
              {showAddForm ? 'Cancel' : '+ Add Connector'}
            </button>
          </div>
        </div>
        {showAddForm && (
          <div className="mb-4">
            <AddConnectorForm onAdded={handleConnectorAdded} />
          </div>
        )}
        {successMsg && (
          <div className="mb-3 px-4 py-2 bg-green-900/50 border border-green-700 text-green-300 text-sm rounded flex items-center justify-between">
            <span>{successMsg}</span>
            <button onClick={() => setSuccessMsg('')} className="text-green-500 hover:text-green-300 ml-4 text-xs">✕</button>
          </div>
        )}
        <div className="bg-gray-900 rounded-lg border border-gray-800 overflow-hidden">
          {connectorsLoading ? (
            <p className="px-4 py-6 text-gray-500 text-sm">Loading connectors...</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-800">
                <tr>
                  <th className="px-4 py-2 text-left text-gray-400">Name</th>
                  <th className="px-4 py-2 text-left text-gray-400">Type</th>
                  <th className="px-4 py-2 text-left text-gray-400">Status</th>
                  <th className="px-4 py-2 text-left text-gray-400">Last Sync</th>
                  <th className="px-4 py-2 text-left text-gray-400">Action</th>
                </tr>
              </thead>
              <tbody>
                {(connectors ?? []).map((c: any) => (
                  <tr key={c.id} className="border-t border-gray-800">
                    <td className="px-4 py-3">{c.name}</td>
                    <td className="px-4 py-3 text-gray-400">{c.type}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-medium ${c.enabled ? 'text-green-400' : 'text-gray-500'}`}>
                        {c.enabled ? '● Active' : '○ Disabled'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-400 text-xs">
                      {c.last_sync_at ? relativeTime(c.last_sync_at) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <SyncButton connectorId={c.id} />
                    </td>
                  </tr>
                ))}
                {!connectors?.length && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-gray-500">No connectors configured</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Users */}
      <section>
        <h3 className="text-lg font-medium mb-3">Users {users ? `(${users.length})` : ''}</h3>
        <div className="bg-gray-900 rounded-lg border border-gray-800 overflow-hidden">
          {usersLoading ? (
            <p className="px-4 py-6 text-gray-500 text-sm">Loading users...</p>
          ) : usersError ? (
            <p className="px-4 py-6 text-red-400 text-sm">Failed to load users — check API auth.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-800">
                <tr>
                  <th className="px-4 py-2 text-left text-gray-400">Email</th>
                  <th className="px-4 py-2 text-left text-gray-400">Role</th>
                  <th className="px-4 py-2 text-left text-gray-400">Last Login</th>
                </tr>
              </thead>
              <tbody>
                {(users ?? []).map((u: any) => (
                  <tr key={u.id} className="border-t border-gray-800">
                    <td className="px-4 py-3">{u.email}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-medium capitalize px-2 py-0.5 rounded ${
                        u.role === 'admin' ? 'bg-purple-900 text-purple-300' :
                        u.role === 'engineer' ? 'bg-blue-900 text-blue-300' : 'text-gray-400'
                      }`}>
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-400 text-xs">
                      {u.last_login_at ? new Date(u.last_login_at).toLocaleString() : '—'}
                    </td>
                  </tr>
                ))}
                {!users?.length && (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-gray-500">No users found</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Audit Log */}
      <section>
        <h3 className="text-lg font-medium mb-3">Audit Log</h3>
        <div className="bg-gray-900 rounded-lg border border-gray-800 overflow-hidden">
          {auditLoading ? (
            <p className="px-4 py-6 text-gray-500 text-sm">Loading audit log...</p>
          ) : auditError ? (
            <p className="px-4 py-6 text-red-400 text-sm">Failed to load audit log — check API auth.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-800">
                <tr>
                  <th className="px-4 py-2 text-left text-gray-400">Time</th>
                  <th className="px-4 py-2 text-left text-gray-400">Action</th>
                  <th className="px-4 py-2 text-left text-gray-400">Resource</th>
                </tr>
              </thead>
              <tbody>
                {(auditLog ?? []).slice(0, auditLimit).map((e: any) => (
                  <tr key={e.id} className="border-t border-gray-800">
                    <td className="px-4 py-3 text-gray-400 text-xs">{relativeTime(e.timestamp)}</td>
                    <td className="px-4 py-3 font-mono text-xs">{e.action}</td>
                    <td className="px-4 py-3 text-gray-400 text-xs">{e.resource_type} {e.resource_id}</td>
                  </tr>
                ))}
                {!auditLog?.length && (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-gray-500">No audit events yet</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {(auditLog?.length ?? 0) > auditLimit && (
            <button
              onClick={() => setAuditLimit((l) => l + 20)}
              className="w-full py-2 text-xs text-gray-500 hover:text-gray-300 border-t border-gray-800 transition-colors"
            >
              Show more ({(auditLog?.length ?? 0) - auditLimit} remaining)
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
