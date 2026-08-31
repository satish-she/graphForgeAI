// GraphForge AI — Neo4j Constraints and Indexes
// Run via: cypher-shell -f 01_constraints.cypher

CREATE CONSTRAINT repository_id IF NOT EXISTS FOR (r:Repository) REQUIRE r.id IS UNIQUE;
CREATE CONSTRAINT service_id IF NOT EXISTS FOR (s:Service) REQUIRE s.id IS UNIQUE;
CREATE CONSTRAINT api_id IF NOT EXISTS FOR (a:API) REQUIRE a.id IS UNIQUE;
CREATE CONSTRAINT engineer_id IF NOT EXISTS FOR (e:Engineer) REQUIRE e.id IS UNIQUE;
CREATE CONSTRAINT team_id IF NOT EXISTS FOR (t:Team) REQUIRE t.id IS UNIQUE;
CREATE CONSTRAINT commit_sha IF NOT EXISTS FOR (c:Commit) REQUIRE c.sha IS UNIQUE;
CREATE CONSTRAINT pr_id IF NOT EXISTS FOR (p:PullRequest) REQUIRE p.id IS UNIQUE;
CREATE CONSTRAINT workitem_id IF NOT EXISTS FOR (w:WorkItem) REQUIRE w.id IS UNIQUE;
CREATE CONSTRAINT release_id IF NOT EXISTS FOR (r:Release) REQUIRE r.id IS UNIQUE;
CREATE CONSTRAINT document_id IF NOT EXISTS FOR (d:Document) REQUIRE d.id IS UNIQUE;
CREATE CONSTRAINT database_id IF NOT EXISTS FOR (db:Database) REQUIRE db.id IS UNIQUE;
CREATE CONSTRAINT environment_id IF NOT EXISTS FOR (e:Environment) REQUIRE e.id IS UNIQUE;

CREATE FULLTEXT INDEX service_search IF NOT EXISTS FOR (s:Service) ON EACH [s.name, s.description];
CREATE FULLTEXT INDEX document_search IF NOT EXISTS FOR (d:Document) ON EACH [d.title, d.content_summary];

CREATE INDEX service_domain IF NOT EXISTS FOR (s:Service) ON (s.domain);
CREATE INDEX service_health IF NOT EXISTS FOR (s:Service) ON (s.health_score);
CREATE INDEX commit_timestamp IF NOT EXISTS FOR (c:Commit) ON (c.timestamp);
CREATE INDEX pr_merged_at IF NOT EXISTS FOR (p:PullRequest) ON (p.merged_at);
