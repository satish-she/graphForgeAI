import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createConnector, deleteConnector, getConnectors, getSyncJobs, triggerSync, updateConnector, clearAICache } from '../lib/api';

function relativeTime(ts?: string | null) {
  if (!ts) return '—';
  const diffMs = Date.now() - new Date(ts).getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffMin < 1440) return `${Math.floor(diffMin / 60)}h ago`;
  return new Date(ts).toLocaleDateString();
}

export default function ConnectorsAdmin() {
  const queryClient = useQueryClient();
  const { data: connectors = [], isLoading } = useQuery({ queryKey: ['connectors'], queryFn: getConnectors, staleTime: 0 });
  const [activeTab, setActiveTab] = useState<'github' | 'local_folder' | 'all'>('all');
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<'local_folder' | 'github'>('github');
  const [path, setPath] = useState('');
  const [org, setOrg] = useState('');
  const [syncAllRepos, setSyncAllRepos] = useState(true);
  const [token, setToken] = useState('');

  const visibleConnectors = connectors.filter((c: any) => activeTab === 'all' || c.type === activeTab);

  const connectorHealth = (connector: any) => {
    if (connector.enabled && (!connector.last_sync_status || connector.last_sync_status === 'completed')) {
      return { label: 'Healthy', color: 'green', text: 'Active and syncing normally.' };
    }
    if (!connector.enabled) {
      return { label: 'Disabled', color: 'gray', text: 'Removed from active syncs.' };
    }
    if (connector.last_sync_status === 'failed' || /invalid|error|disabled/i.test(String(connector.last_sync_status ?? ''))) {
      return { label: 'Blocked', color: 'red', text: 'Invalid configuration or access issue.' };
    }
    return { label: 'Pending', color: 'yellow', text: 'Waiting for next sync cycle.' };
  };

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['connectors'] });
    await queryClient.invalidateQueries({ queryKey: ['services'] });
    await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    await clearAICache().catch(() => undefined);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!name.trim()) {
      setError('Name is required.');
      return;
    }
    if (type === 'local_folder' && !path.trim()) {
      setError('Folder path is required.');
      return;
    }
    if (type === 'github' && !org.trim()) {
      setError(syncAllRepos ? 'GitHub org or user is required.' : 'GitHub repo URL is required.');
      return;
    }

    setSubmitting(true);
    try {
      const config: Record<string, string> = type === 'github'
        ? {
            ...(syncAllRepos ? { org } : { repo_url: org.trim(), org: org.trim() }),
            scope: syncAllRepos ? 'all' : 'single',
            ...(token.trim() ? { token } : {}),
          }
        : { path };
      const item = await createConnector({ name: name.trim(), type, config });
      setName('');
      setPath('');
      setOrg('');
      setToken('');
      setShowForm(false);
      setSuccess(`${item.name} was added.`);
      await refreshAll();
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'Unable to add connector.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (connector: any, enabled: boolean) => {
    try {
      await updateConnector(connector.id, { enabled });
      await refreshAll();
      setSuccess(`${connector.name} ${enabled ? 'enabled' : 'disabled'}.`);
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'Unable to update connector state.');
    }
  };

  const handleRemove = async (connector: any) => {
    try {
      await deleteConnector(connector.id);
      await refreshAll();
      setSuccess(`${connector.name} was disabled and removed from active syncs.`);
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'Unable to remove connector.');
    }
  };

  const handleSync = async (connector: any) => {
    try {
      await triggerSync(connector.id, connector.sync_mode ?? 'incremental');
      await refreshAll();
      setSuccess(`Sync queued for ${connector.name}.`);
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'Unable to trigger sync.');
    }
  };

  return (
    <div className="p-8 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="soft-label text-xs uppercase tracking-[0.18em]">System configuration</p>
          <h2 className="mt-2 text-3xl font-semibold text-white">Connector Administration</h2>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="rounded-xl border border-blue-700 bg-blue-600 px-3 py-2 text-sm text-white hover:bg-blue-500 transition-all active:scale-95"
        >
          {showForm ? 'Cancel' : '+ Add connector'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-800 bg-red-950/60 px-4 py-2 text-sm text-red-300">{error}</div>
      )}
      {success && (
        <div className="rounded-xl border border-green-800 bg-green-950/50 px-4 py-2 text-sm text-green-300">{success}</div>
      )}

      {showForm && (
        <form onSubmit={handleAdd} className="rounded-2xl border border-gray-800 bg-gray-900 p-5 space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Connector name"
              className="rounded-xl border border-gray-700 bg-gray-950 px-3 py-2 text-sm text-white placeholder:text-gray-500"
            />
            <select
              value={type}
              onChange={(e) => setType(e.target.value as 'local_folder' | 'github')}
              className="rounded-xl border border-gray-700 bg-gray-950 px-3 py-2 text-sm text-white"
            >
              <option value="github">GitHub</option>
              <option value="local_folder">Local Folder</option>
            </select>
          </div>

          {type === 'local_folder' ? (
            <input
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="Absolute path to the source folder"
              className="w-full rounded-xl border border-gray-700 bg-gray-950 px-3 py-2 text-sm text-white placeholder:text-gray-500"
            />
          ) : (
            <>
              <div className="flex items-center gap-3 rounded-xl border border-gray-700 bg-gray-950 px-3 py-2">
                <input
                  id="github-sync-scope"
                  type="checkbox"
                  checked={!syncAllRepos}
                  onChange={(e) => setSyncAllRepos(!e.target.checked)}
                  className="h-4 w-4 rounded border-gray-600 bg-gray-900 text-blue-600 focus:ring-blue-500"
                />
                <label htmlFor="github-sync-scope" className="flex flex-col text-sm text-gray-200">
                  <span className="font-medium">Sync only one repo URL</span>
                  <span className="text-xs text-gray-500">Leave unchecked to sync all repos for the selected GitHub owner or user.</span>
                </label>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <input
                  value={org}
                  onChange={(e) => setOrg(e.target.value)}
                  placeholder={syncAllRepos ? 'GitHub org/user' : 'Full repo URL (https://github.com/owner/repo)'}
                  className="rounded-xl border border-gray-700 bg-gray-950 px-3 py-2 text-sm text-white placeholder:text-gray-500"
                />
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="GitHub token (optional for public repos)"
                  className="rounded-xl border border-gray-700 bg-gray-950 px-3 py-2 text-sm text-white placeholder:text-gray-500"
                />
              </div>
            </>
          )}

          <div className="flex items-center gap-3">
            <button type="submit" disabled={submitting} className="rounded-xl bg-blue-600 px-4 py-2 text-sm text-white transition-all hover:bg-blue-500 active:scale-95 disabled:opacity-50 disabled:active:scale-100">
              {submitting ? 'Adding...' : 'Save connector'}
            </button>
            <span className="text-xs text-gray-500">No duplicate names are allowed for active connectors.</span>
          </div>
        </form>
      )}

      <div className="flex items-center gap-3">
        {['all', 'github', 'local_folder'].map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab as 'all' | 'github' | 'local_folder')}
            className={`rounded-full border px-3 py-1.5 text-xs uppercase tracking-[0.12em] transition-colors ${
              activeTab === tab ? 'border-blue-600 bg-blue-900/30 text-blue-200' : 'border-gray-700 bg-gray-900 text-gray-400 hover:border-gray-600 hover:text-gray-200'
            }`}
          >
            {tab === 'all' ? 'All' : tab === 'github' ? 'GitHub' : 'Local folder'}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="rounded-2xl border border-gray-800 bg-gray-900 p-5 text-sm text-gray-500">Loading connectors…</div>
      ) : (
        <div className="grid gap-4">
          {visibleConnectors.length === 0 ? (
            <div className="rounded-2xl border border-gray-800 bg-gray-900 p-5 text-sm text-gray-500">No connectors match this filter.</div>
          ) : (
            visibleConnectors.map((c: any) => (
              <div key={c.id} className={`hover-card rounded-2xl border p-4 ${c.enabled ? 'border-green-800/60 bg-slate-900' : 'border-gray-800 bg-gray-900/70 opacity-75'}`}>
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-semibold text-white">{c.name}</h3>
                      {(() => {
                        const health = connectorHealth(c);
                        return (
                          <span className={`rounded-full px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${
                            health.color === 'green' ? 'bg-green-900 text-green-300' :
                            health.color === 'red' ? 'bg-red-900 text-red-300' :
                            health.color === 'yellow' ? 'bg-yellow-900 text-yellow-300' : 'bg-gray-800 text-gray-400'
                          }`}>
                            {health.label}
                          </span>
                        );
                      })()}
                    </div>
                    <p className="mt-1 text-xs text-gray-400">{c.type} · last sync {relativeTime(c.last_sync_at)}</p>
                    <p className="mt-1 text-[11px] text-gray-500">
                      {connectorHealth(c).text}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSync(c)}
                      disabled={!c.enabled}
                      className="rounded-lg border border-blue-700 bg-blue-900/30 px-3 py-1.5 text-xs font-medium text-blue-200 transition-all hover:bg-blue-900/60 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100"
                    >
                      Sync now
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggle(c, !c.enabled)}
                      className="rounded-lg border border-gray-700 bg-gray-800 px-3 py-1.5 text-xs text-gray-200 transition-all hover:bg-gray-700 active:scale-95"
                    >
                      {c.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(c)}
                      className="rounded-lg border border-red-700 bg-red-900/30 px-3 py-1.5 text-xs text-red-200 transition-all hover:bg-red-900/60 active:scale-95"
                    >
                      Remove
                    </button>
                  </div>
                </div>

                <div className="mt-4 text-xs text-gray-500">
                  {c.enabled ? 'This connector is active and included in scheduled syncs.' : 'This connector is disabled and will not run until re-enabled.'}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
