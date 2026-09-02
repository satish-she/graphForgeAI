// GraphForge AI — Traceability demo seed
//
// The /traceability endpoint (backend/src/routes/traceability.ts) walks
// Repository <- WorkItem/PullRequest/Release, PullRequest -> Commit. None of
// these node types/relationships are ever created by the local-folder
// connector, and the GitHub connector's PR writer dropped the
// PullRequest -[:IN_REPOSITORY]-> Repository edge (fixed separately in
// connectors/graph/writer.py). Net effect: the graph never had a real
// traceability chain to show, so the endpoint always fabricated placeholder
// text. This seeds one real, coherent chain on the payment-service repo.
//
// Run with:
//   docker exec -i graphforge-neo4j cypher-shell -u neo4j -p graphforge2026 --format plain < scripts/seed-traceability-demo.cypher

MATCH (repo:Repository {id: 'local:payment-service'})
SET repo.name = 'payment-service',
    repo.full_name = 'graphforge-demo/payment-service',
    repo.last_commit_at = '2026-08-30T16:45:00Z';

MERGE (feature:WorkItem {id: 'wi:payment-service:partial-refunds-feature'})
SET feature.title = 'Feature: Add partial refund support to Payment Service',
    feature.type = 'Feature',
    feature.status = 'Done';

MERGE (story:WorkItem {id: 'wi:payment-service:partial-refunds-story'})
SET story.title = 'Story: Implement refund API endpoint and ledger reversal',
    story.type = 'Story',
    story.status = 'Done';

MATCH (feature:WorkItem {id: 'wi:payment-service:partial-refunds-feature'}), (repo:Repository {id: 'local:payment-service'})
MERGE (feature)-[:BELONGS_TO]->(repo);

MATCH (story:WorkItem {id: 'wi:payment-service:partial-refunds-story'}), (repo:Repository {id: 'local:payment-service'})
MERGE (story)-[:BELONGS_TO]->(repo);

MERGE (pr:PullRequest {id: 'local:payment-service:pr:482'})
SET pr.title = 'Add partial refund endpoint and ledger reversal to Payment Service',
    pr.number = 482,
    pr.state = 'merged',
    pr.merged_at = '2026-08-30T15:30:00Z';

MATCH (pr:PullRequest {id: 'local:payment-service:pr:482'}), (repo:Repository {id: 'local:payment-service'})
MERGE (pr)-[:IN_REPOSITORY]->(repo);

MERGE (commit:Commit {sha: 'a7c3f91e4b2d8f6017c5e9a3b6d4f2810e9c7a4d'})
SET commit.message = 'feat(payment): add partial refund endpoint and ledger reversal',
    commit.timestamp = '2026-08-30T15:12:00Z';

MATCH (pr:PullRequest {id: 'local:payment-service:pr:482'}), (commit:Commit {sha: 'a7c3f91e4b2d8f6017c5e9a3b6d4f2810e9c7a4d'})
MERGE (pr)-[:CONTAINS_COMMIT]->(commit);

MERGE (release:Release {id: 'release:payment-service:v1.4.0'})
SET release.name = 'payment-service v1.4.0',
    release.tag_name = 'v1.4.0',
    release.published_at = '2026-08-30T16:45:00Z';

MATCH (release:Release {id: 'release:payment-service:v1.4.0'}), (repo:Repository {id: 'local:payment-service'})
MERGE (release)-[:HAS_RELEASE]->(repo);
