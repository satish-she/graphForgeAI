import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getUsers, getAuditLog } from '../lib/api';

function relativeTime(ts: string): string {
  const diffMs = Date.now() - new Date(ts).getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffMin < 1440) return `${Math.floor(diffMin / 60)}h ago`;
  return new Date(ts).toLocaleDateString();
}

export default function Admin() {
  const { data: users, isLoading: usersLoading, error: usersError } = useQuery({
    queryKey: ['users'],
    queryFn: getUsers,
  });
  const { data: auditLog, isLoading: auditLoading, error: auditError } = useQuery({
    queryKey: ['audit'],
    queryFn: getAuditLog,
  });
  const [auditLimit, setAuditLimit] = useState(20);

  return (
    <div className="p-8 space-y-8">
      <h2 className="text-2xl font-semibold">Admin</h2>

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
                  <tr key={u.id} className="border-t border-gray-800 transition-colors hover:bg-gray-800/50">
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
                  <tr key={e.id} className="border-t border-gray-800 transition-colors hover:bg-gray-800/50">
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
              className="w-full py-2 text-xs text-gray-500 hover:text-gray-300 hover:bg-gray-800/40 border-t border-gray-800 transition-colors"
            >
              Show more ({(auditLog?.length ?? 0) - auditLimit} remaining)
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
