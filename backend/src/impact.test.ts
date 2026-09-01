import { describe, it, expect } from 'vitest';
import { dedupeImpactResults } from './lib/impact';

describe('impact traversal', () => {
  it('removes duplicate affected services while preserving the highest risk signal', () => {
    const rows: any[] = [
      { serviceId: 'svc-1', serviceName: 'Payments API', depth: 1, riskLevel: 'MEDIUM', owners: ['Team A'] },
      { serviceId: 'svc-1', serviceName: 'Payments API', depth: 1, riskLevel: 'HIGH', owners: ['Team A'] },
      { serviceId: 'svc-2', serviceName: 'Billing Worker', depth: 2, riskLevel: 'LOW', owners: ['Team B'] },
    ];

    const deduped = dedupeImpactResults(rows);

    expect(deduped).toHaveLength(2);
    expect(deduped.find((r) => r.serviceId === 'svc-1')?.riskLevel).toBe('HIGH');
    expect(deduped.map((r) => r.serviceId)).toEqual(['svc-1', 'svc-2']);
  });
});
