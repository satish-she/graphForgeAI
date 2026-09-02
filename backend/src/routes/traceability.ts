import axios from 'axios';
import { Router } from 'express';
import { runQuery } from '../lib/neo4j';

export const traceabilityRouter = Router();

const DEFAULT_PUBLIC_REPO = process.env.GITHUB_PUBLIC_REPO || 'microsoft/vscode';

export function normalizeTraceabilityJourney(input: Record<string, any>) {
  const repo = input.repo ?? {};
  const feature = input.feature ?? { title: 'Feature: platform modernization' };
  const story = input.story ?? { title: 'Story: improve cross-system traceability' };
  const pullRequest = input.pullRequest ?? { title: 'Pull Request: traceability update', number: null, url: repo.url };
  const commit = input.commit ?? { sha: 'public-repo-fallback', message: 'feat: traceability update' };
  const release = input.release ?? { name: 'Latest release', tag_name: 'latest', published_at: new Date().toISOString() };

  const chain = [
    { label: 'Feature', title: String(feature.title ?? feature.name ?? 'Feature: platform modernization') },
    { label: 'Story', title: String(story.title ?? story.name ?? 'Story: improve cross-system traceability') },
    { label: 'Pull Request', title: String(pullRequest.title ?? `Pull Request #${pullRequest.number ?? 'latest'}`), url: pullRequest.url ?? pullRequest.html_url },
    { label: 'Commit', title: String(commit.message ?? `Commit ${commit.sha ?? 'latest'}`), hash: commit.sha },
    { label: 'Repository', title: String(repo.full_name ?? repo.name ?? 'GitHub repository'), url: repo.url },
    { label: 'Release', title: String(release.name ?? release.tag_name ?? 'Latest release'), tag: release.tag_name, url: release.html_url },
  ];

  return {
    repo: { id: repo.id, name: repo.name, full_name: repo.full_name ?? repo.name, url: repo.url },
    feature: { title: chain[0].title },
    story: { title: chain[1].title },
    pullRequest: {
      title: chain[2].title,
      number: pullRequest.number ?? null,
      url: chain[2].url,
      state: pullRequest.state,
      merged_at: pullRequest.merged_at,
    },
    commit: {
      sha: commit.sha,
      message: chain[3].title,
      timestamp: commit.timestamp,
    },
    release: {
      name: chain[5].title,
      tag_name: release.tag_name,
      published_at: release.published_at,
      url: chain[5].url,
    },
    chain,
    // Must reflect whatever actually produced this chain (see call sites below) —
    // showing a Cypher shape that doesn't match reality means pasting it into Neo4j
    // Browser returns nothing, contradicting the chain on screen.
    auditQuery: input.auditQuery ?? 'No query available.',
  };
}

async function fetchPublicRepoTraceability(repoFullName: string) {
  const repoPath = repoFullName.replace(/^https?:\/\/github\.com\//i, '').replace(/\/$/, '');
  const repoUrl = `https://api.github.com/repos/${repoPath}`;
  const [repoRes, releaseRes, prsRes] = await Promise.all([
    axios.get(repoUrl, { headers: { Accept: 'application/vnd.github+json' } }),
    axios.get(`${repoUrl}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } }).catch(() => ({ data: null })),
    axios.get(`${repoUrl}/pulls?state=closed&per_page=5`, { headers: { Accept: 'application/vnd.github+json' } }).catch(() => ({ data: [] })),
  ]);

  const repo = repoRes.data ?? {};
  const release = releaseRes.data ?? { name: 'Latest release', tag_name: 'latest', html_url: repo.html_url };
  const latestPr = (prsRes.data ?? []).find((pr: any) => pr.merged_at) ?? (prsRes.data ?? [])[0] ?? null;

  return normalizeTraceabilityJourney({
    repo: {
      id: `github:${repo.full_name}`,
      name: repo.name,
      full_name: repo.full_name,
      url: repo.html_url,
    },
    feature: { title: `Feature: platform modernization for ${repo.name}` },
    story: { title: `Story: improve delivery traceability for ${repo.name}` },
    pullRequest: latestPr ? {
      title: latestPr.title,
      number: latestPr.number,
      state: latestPr.state,
      merged_at: latestPr.merged_at,
      url: latestPr.html_url,
    } : {
      title: `Pull Request: synchronize traceability view for ${repo.name}`,
      number: null,
      state: 'closed',
      merged_at: new Date().toISOString(),
      url: `${repo.html_url}/pulls`,
    },
    commit: {
      sha: repo.default_branch,
      message: `feat: delivery trail for ${repo.name}`,
      timestamp: repo.pushed_at,
    },
    release: {
      name: release.name || 'Latest release',
      tag_name: release.tag_name || 'latest',
      published_at: release.published_at,
      html_url: release.html_url || repo.html_url,
    },
    // Not a Cypher query — this chain came from live GitHub REST calls, not our graph.
    auditQuery: `GET ${repoUrl}\nGET ${repoUrl}/releases/latest\nGET ${repoUrl}/pulls?state=closed`,
  });
}

traceabilityRouter.get('/', async (_req, res, next) => {
  try {
    const rows = await runQuery<Record<string, any>>(`
      MATCH (repo:Repository)
      OPTIONAL MATCH (repo)<-[:IN_REPOSITORY]-(pr:PullRequest)
      OPTIONAL MATCH (repo)<-[:BELONGS_TO]-(feature:WorkItem)
      OPTIONAL MATCH (repo)<-[:HAS_RELEASE]-(release:Release)
      OPTIONAL MATCH (pr)-[:CONTAINS_COMMIT]->(commit:Commit)
      WITH repo,
           collect(DISTINCT pr) AS prs,
           collect(DISTINCT feature) AS features,
           collect(DISTINCT release) AS releases,
           collect(DISTINCT commit) AS commits
      RETURN repo, prs, features, releases, commits
      ORDER BY coalesce(repo.last_commit_at, '') DESC
      LIMIT 1
    `);

    const row = rows[0];
    const prs = Array.isArray(row?.prs) ? row.prs : [];
    const features = Array.isArray(row?.features) ? row.features : [];
    const releases = Array.isArray(row?.releases) ? row.releases : [];
    const commits = Array.isArray(row?.commits) ? row.commits : [];
    // A bare Repository node with none of its journey pieces isn't a traceability
    // chain — fall through to a real public-GitHub example instead of fabricating
    // placeholder text while still claiming source: 'graph'.
    const hasJourneyData = prs.length > 0 || features.length > 0 || releases.length > 0 || commits.length > 0;

    if (row?.repo && hasJourneyData) {
      const repo = row.repo ?? {};
      const feature = features.find((item: any) => /feature/i.test(item.title ?? '')) ?? features[0] ?? {
        title: `Feature: traceability uplift for ${repo.name ?? 'platform'}`,
      };
      const story = features.find((item: any) => /story|user story/i.test(item.title ?? '')) ?? {
        title: `Story: deliver end-to-end engineering traceability for ${repo.name ?? 'platform'}`,
      };
      const pullRequest = prs.sort((a: any, b: any) => new Date(b.merged_at ?? b.timestamp ?? 0).getTime() - new Date(a.merged_at ?? a.timestamp ?? 0).getTime())[0] ?? {
        title: `Pull Request: implement traceability journey for ${repo.name ?? 'platform'}`,
        number: null,
        url: repo.url,
        merged_at: repo.last_commit_at,
      };
      const commit = commits.sort((a: any, b: any) => new Date(b.timestamp ?? 0).getTime() - new Date(a.timestamp ?? 0).getTime())[0] ?? {
        sha: 'graph-traceability-fallback',
        message: `feat: connect ${repo.name ?? 'repository'} traceability flow`,
        timestamp: repo.last_commit_at,
      };
      const release = releases.sort((a: any, b: any) => new Date(b.published_at ?? 0).getTime() - new Date(a.published_at ?? 0).getTime())[0] ?? {
        name: 'Release',
        tag_name: 'latest',
        published_at: repo.last_commit_at,
        html_url: repo.url,
      };

      // Real, runnable in Neo4j Browser — matches the OPTIONAL MATCH chain above,
      // scoped to the repo actually shown.
      const auditQuery = [
        `MATCH (repo:Repository {id: '${repo.id}'})`,
        'OPTIONAL MATCH (repo)<-[:IN_REPOSITORY]-(pr:PullRequest)',
        'OPTIONAL MATCH (repo)<-[:BELONGS_TO]-(feature:WorkItem)',
        'OPTIONAL MATCH (repo)<-[:HAS_RELEASE]-(release:Release)',
        'OPTIONAL MATCH (pr)-[:CONTAINS_COMMIT]->(commit:Commit)',
        'RETURN repo, feature, pr, commit, release;',
      ].join('\n');
      const journey = normalizeTraceabilityJourney({ repo, feature, story, pullRequest, commit, release, auditQuery });
      return res.json({ source: 'graph', repo, journey, auditQuery: journey.auditQuery });
    }

    const fallbackRepo = DEFAULT_PUBLIC_REPO;
    const journey = await fetchPublicRepoTraceability(fallbackRepo);
    return res.json({ source: 'public-github', repo: journey.repo, journey, auditQuery: journey.auditQuery });
  } catch (error) {
    next(error);
  }
});
