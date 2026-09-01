import { describe, it, expect } from 'vitest';
import { buildServiceFilters, buildServiceLookupCandidates } from './routes/services';

describe('buildServiceFilters', () => {
  it('excludes dependency packages and supports text search', () => {
    const result = buildServiceFilters({ q: 'auth', domain: 'payments' });

    expect(result.clauses).toContain(
      "coalesce(s.service_type, 'service') <> 'dependency' AND coalesce(s.is_dependency, false) = false"
    );
    expect(result.params.search).toBe('auth');
    expect(result.params.domain).toBe('payments');
  });

  it('allows dependency nodes when explicitly requested', () => {
    const result = buildServiceFilters({ includeDependencies: true, q: 'redis' });

    expect(result.clauses).toContain('toLower(coalesce(s.name, "")) CONTAINS toLower($search)');
    expect(result.params.search).toBe('redis');
  });

  it('normalizes local and GitHub service lookup ids', () => {
    const ids = buildServiceLookupCandidates('github:sshewale/5-years-of-love:service');

    expect(ids).toContain('github:sshewale/5-years-of-love:service');
    expect(ids).toContain('github:sshewale/5-years-of-love');
    expect(ids).toContain('sshewale/5-years-of-love');
    expect(ids).toContain('5-years-of-love');
  });

  it('normalizes lowercase local service names from the browser route', () => {
    const ids = buildServiceLookupCandidates('local/QCManage');

    expect(ids).toContain('local/QCManage');
    expect(ids).toContain('QCManage');
    expect(ids).toContain('qcmanage');
  });
});
