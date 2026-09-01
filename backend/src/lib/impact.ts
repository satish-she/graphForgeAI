export type ImpactRow = {
  serviceId: string;
  serviceName?: string;
  depth?: number;
  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
  owners?: string[];
};

const riskWeight: Record<string, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
};

export function dedupeImpactResults(rows: ImpactRow[]): ImpactRow[] {
  const byId = new Map<string, ImpactRow>();

  for (const row of rows) {
    const key = String(row.serviceId ?? row.serviceName ?? '').trim();
    if (!key) continue;

    const existing = byId.get(key);
    if (!existing) {
      byId.set(key, { ...row, owners: Array.from(new Set(row.owners ?? [])) });
      continue;
    }

    const existingRisk = riskWeight[String(existing.riskLevel ?? 'LOW').toUpperCase()] ?? 1;
    const nextRisk = riskWeight[String(row.riskLevel ?? 'LOW').toUpperCase()] ?? 1;

    byId.set(key, {
      ...existing,
      ...row,
      depth: Math.min(existing.depth ?? row.depth ?? 1, row.depth ?? existing.depth ?? 1),
      riskLevel: nextRisk > existingRisk ? row.riskLevel : existing.riskLevel,
      owners: Array.from(new Set([...(existing.owners ?? []), ...(row.owners ?? [])])),
    });
  }

  return Array.from(byId.values()).sort((a, b) => Number(a.depth ?? 99) - Number(b.depth ?? 99));
}
