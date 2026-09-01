// GraphForge AI — Architecture Intelligence demo seed
//
// Adds one real example of each risk the /architecture page detects, on top
// of the existing demo dataset. Safe to re-run (idempotent via MERGE/id match).
//
// Run with:
//   docker exec -i graphforge-neo4j cypher-shell -u neo4j -p graphforge2026 --format plain < scripts/seed-architecture-demo.cypher

// 1. Circular Dependency
// Existing chain: loyalty-service -[:DEPENDS_ON]-> campaign-service -[:DEPENDS_ON]-> analytics-service
// Close the loop so analytics-service depends back on loyalty-service.
MATCH (a:Service {id: 'local:analytics-service:service'}), (b:Service {id: 'local:loyalty-service:service'})
MERGE (a)-[r:DEPENDS_ON]->(b)
SET r.criticality = 'medium', r.source = 'demo-seed';

// 2. Orphan Service
// A standalone legacy job: no other service depends on it, and no team/engineer owns it.
MERGE (orphan:Service {id: 'local:legacy-reporting-service:service'})
SET orphan.name = 'legacy-reporting-service',
    orphan.domain = 'legacy-reporting-service',
    orphan.service_type = 'service',
    orphan.is_dependency = false,
    orphan.category = 'package',
    orphan.source = 'demo-seed',
    orphan.visibility = 'internal',
    orphan.health_score = 28,
    orphan.ownership_score = 0,
    orphan.documentation_score = 10,
    orphan.dependency_risk_score = 0,
    orphan.bus_factor_score = 0,
    orphan.test_coverage_score = 15,
    orphan.description = 'Standalone nightly reporting batch job — no other service depends on it and no team has claimed ownership.';

// 3. Unowned Service
// A shared utility service with real dependents, but no CODEOWNERS/team match — high blast radius, zero ownership.
MERGE (flags:Service {id: 'local:feature-flag-service:service'})
SET flags.name = 'feature-flag-service',
    flags.domain = 'feature-flag-service',
    flags.service_type = 'service',
    flags.is_dependency = false,
    flags.category = 'package',
    flags.source = 'demo-seed',
    flags.visibility = 'internal',
    flags.health_score = 45,
    flags.ownership_score = 0,
    flags.documentation_score = 40,
    flags.dependency_risk_score = 60,
    flags.bus_factor_score = 0,
    flags.test_coverage_score = 55,
    flags.description = 'Shared feature-flag toggling service consumed by multiple teams — no owning team recorded in CODEOWNERS.';

MATCH (re:Service {id: 'local:recommendation-engine:service'}), (flags:Service {id: 'local:feature-flag-service:service'})
MERGE (re)-[r1:DEPENDS_ON]->(flags)
SET r1.criticality = 'medium', r1.source = 'demo-seed';

MATCH (gw:Service {id: 'local:api-gateway:service'}), (flags:Service {id: 'local:feature-flag-service:service'})
MERGE (gw)-[r2:DEPENDS_ON]->(flags)
SET r2.criticality = 'medium', r2.source = 'demo-seed';
