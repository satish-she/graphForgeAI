import { describe, it, expect } from 'vitest';
import { calculateOwnershipConfidence, ownershipBand } from './lib/ownership';

describe('ownership confidence', () => {
  it('applies the locked weighted formula for codeowners, commit, PR, and team matches', () => {
    const score = calculateOwnershipConfidence({
      hasCodeowners: true,
      topCommitterMatch: true,
      prReviewMajorityMatch: true,
      teamMetadataMatch: true,
    });

    expect(score).toBe(100);
    expect(ownershipBand(score)).toBe('HIGH');
  });

  it('lowers confidence when evidence is sparse and keeps the calculation reproducible', () => {
    const score = calculateOwnershipConfidence({
      hasCodeowners: false,
      topCommitterMatch: false,
      prReviewMajorityMatch: true,
      teamMetadataMatch: false,
    });

    expect(score).toBe(20);
    expect(ownershipBand(score)).toBe('LOW');
  });
});
