export type OwnershipEvidence = {
  hasCodeowners: boolean;
  topCommitterMatch: boolean;
  prReviewMajorityMatch: boolean;
  teamMetadataMatch: boolean;
};

export function calculateOwnershipConfidence(evidence: OwnershipEvidence): number {
  const score =
    (evidence.hasCodeowners ? 40 : 0) +
    (evidence.topCommitterMatch ? 25 : 0) +
    (evidence.prReviewMajorityMatch ? 20 : 0) +
    (evidence.teamMetadataMatch ? 15 : 0);

  return Math.max(0, Math.min(100, score));
}

export function ownershipBand(score: number): 'LOW' | 'MEDIUM' | 'HIGH' {
  if (score < 40) return 'LOW';
  if (score < 70) return 'MEDIUM';
  return 'HIGH';
}
