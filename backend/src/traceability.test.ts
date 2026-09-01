import { describe, it, expect } from 'vitest';
import { normalizeTraceabilityJourney } from './routes/traceability';

describe('normalizeTraceabilityJourney', () => {
  it('builds a feature -> story -> PR -> commit -> repo -> release chain', () => {
    const journey = normalizeTraceabilityJourney({
      repo: { name: 'platform-api', full_name: 'acme/platform-api', url: 'https://github.com/acme/platform-api' },
      feature: { title: 'Feature: SSO authentication' },
      story: { title: 'Story: login for enterprise users' },
      pullRequest: { title: 'Feature: SSO authentication Story: login for enterprise users', number: 42, state: 'closed', merged_at: '2026-08-24T09:30:00Z' },
      commit: { sha: 'abc1234', message: 'feat: wire login flow for SSO users', timestamp: '2026-08-24T09:00:00Z' },
      release: { name: 'Release v1.9.0', tag_name: 'v1.9.0', published_at: '2026-08-25T12:00:00Z' },
    });

    expect(journey.feature.title).toContain('SSO');
    expect(journey.story.title).toContain('login');
    expect(journey.pullRequest.number).toBe(42);
    expect(journey.commit.sha).toBe('abc1234');
    expect(journey.release.tag_name).toBe('v1.9.0');
    expect(journey.chain.map((step) => step.label)).toEqual([
      'Feature',
      'Story',
      'Pull Request',
      'Commit',
      'Repository',
      'Release',
    ]);
  });
});
