# GraphForge AI — CLAUDE.md
### Project Intelligence File for Claude Code | TechCon 2026

---

## Project Identity

**Product:** GraphForge AI
**Tagline:** The Enterprise Engineering Brain
**Event:** TechCon 2026 (Encora internal innovation competition)
**Round 1 submission date:** August 7, 2026
**Contact:** Satish.Shewale@encora.com

---

## What This Project Is

GraphForge AI is an **Enterprise Engineering Intelligence Platform** that builds a living, queryable Knowledge Graph connecting repositories, services, APIs, teams, work items, documents, and architectural decisions across an enterprise engineering estate. Engineers ask questions in plain English and receive precise, cited answers.

This repo contains the MVP implementation targeting a **20-day sprint** delivery by a **4-developer team** for the TechCon 2026 Round 2 live demo.

---

## Repository Structure

```
/
├── CLAUDE.md                  ← This file (project intelligence for Claude Code)
├── docs/
│   ├── BRD.md                 ← Business Requirements Document
│   ├── SAD.md                 ← Solution Architecture Document
│   ├── LLD.md                 ← Low-Level Design
│   ├── DECISIONS.md           ← Locked decisions (ground truth for the build)
│   └── OPEN_QUESTIONS.md      ← Questions still needing answers
├── backend/                   ← Node.js/TypeScript API server (Dev 1 + Dev 2)
├── connectors/                ← Python connector workers (Dev 4)
├── frontend/                  ← React web portal (Dev 3)
├── infra/                     ← Docker Compose + DB init scripts
└── scripts/                   ← Seed scripts, demo data preparation
```

---

## Technology Stack

| Layer | Technology | Notes |
|---|---|---|
| Knowledge Graph | Neo4j 5.x Community Edition | Cypher for all graph queries |
| Relational DB | PostgreSQL 15 | Users, connectors, audit log, sync state |
| Vector Search | pgvector (PostgreSQL extension) | Document chunk embeddings |
| API Server | Node.js (TypeScript) + Express + Apollo GraphQL | |
| Connectors | Python | PyGithub, watchdog, pdfplumber, python-docx, etc. |
| Frontend | React (TypeScript) | React Query, Cytoscape.js, Recharts, Tailwind CSS |
| Auth | Microsoft Entra ID (OIDC / OAuth 2.0) | Simplified auth acceptable for demo env |
| LLM (primary) | Ollama (local) | Models: llama3.2:8b or mistral:7b |
| LLM (secondary) | Azure OpenAI / OpenAI | Switchable via `AI_PROVIDER` env var |
| Deployment | Docker Compose (MVP) → Azure AKS (Phase 2) | |

---

## Team

| Developer | Role | Owns |
|---|---|---|
| Dev 1 | Backend Lead | Neo4j schema, graph writer, event processor, ownership engine, impact analysis BFS, health score, API layer |
| Dev 2 | AI/ML Engineer | AI provider abstraction, embedding pipeline, Graph-RAG, hybrid retrieval, re-ranking, structured output, confidence gating |
| Dev 3 | Frontend Lead | React portal, Cytoscape.js graph visualiser, dashboard, chat UI, health radar charts |
| Dev 4 | Data + Security | Local folder connector (3 real projects), GitHub connector, Entra ID auth, RBAC, audit log, demo data prep |

---

## Delivery Plan (20 Business Days)

| Week | Dev 1 (Backend) | Dev 2 (AI/ML) | Dev 3 (Frontend) | Dev 4 (Data+Security) |
|---|---|---|---|---|
| Week 1 | Neo4j schema, graph writer, event processor | AI provider abstraction, embedding pipeline, pgvector setup | React scaffold, routing, Cytoscape setup | Local folder connector (3 projects), GitHub connector |
| Week 2 | Ownership engine, impact analysis BFS, health score | Graph-RAG pipeline, hybrid retrieval, confidence gating, structured output | Dashboard, graph explorer, health radar, chat UI | Entra ID auth, RBAC, audit logging, data quality |
| Week 3 | API layer, performance tuning, integration | Re-ranking, grounding check, accuracy testing | Polish, citations UI, mobile-friendly, demo scenarios | Demo dataset prep, security hardening, rehearsal |

---

## Core Capabilities (All MVP)

1. **Knowledge Graph Construction** — GitHub + Local Documents ingested into Neo4j
2. **Ownership Discovery** — CODEOWNERS + commit history + PR history + org chart → confidence score
3. **Impact Analysis** — BFS multi-hop traversal → risk-ranked affected services
4. **Dependency Mapping** — Upstream/downstream visualization; circular dep detection
5. **Engineering Health Score** — 5-dimension radar: Ownership, Docs, Dep Risk, Bus Factor, Test Coverage
6. **Architecture Intelligence** — Circular deps, orphan services, unowned repos
7. **AI Engineering Copilot** — Graph-RAG over Neo4j + pgvector; natural language Q&A with citations
8. **Web Portal** — Dashboard, graph explorer, chat UI, per-service detail page

---

## Key Algorithms

### Ownership Confidence Score Formula (LOCKED)
```
Confidence = (CODEOWNERS present? × 40%) +
             (Top committer in 90d matches team? × 25%) +
             (PR review majority from team? × 20%) +
             (Org chart team metadata match? × 15%)
Range: 0–100. Confidence < 40 = LOW, 40–69 = MEDIUM, 70+ = HIGH
```

### Engineering Health Score Formula (LOCKED)
```
Health Score = (Ownership Clarity × 30%) +
               (Documentation Coverage × 20%) +
               (Dependency Risk × 20%) +
               (Bus Factor × 15%) +
               (Test Coverage × 15%)
Grade: A (85+), B (70–84), C (55–69), D (40–54), F (<40)
```

### Graph-RAG Accuracy Stack (LOCKED)
| Priority | Option | Week |
|---|---|---|
| 1 | Structured Output + Validation (Zod / instructor) | Week 1 |
| 1 | Confidence Gating (< 40% → low-confidence response) | Week 1 |
| 2 | Hybrid Retrieval (Graph + Vector + Keyword) | Week 2 |
| 3 | Cross-Encoder Re-ranking (ms-marco-MiniLM-L-6-v2) | Week 2 |
| 4 | Answer Grounding Check (secondary small LLM call) | Week 3 |

---

## Demo Dataset

**3 real local projects** (anonymized where needed):
- Strip PII: engineer emails → `engineer-N@graphforge.demo`
- Strip client-specific names → generic domain names
- Keep: architecture structure, dependency graph, file counts
- Confirm legal clearance before using any client-originated data

**Success threshold:** ≥ 50 Neo4j nodes, ≥ 30 relationships before Week 2.

---

## The Three Demo Moments (Target)

1. **Ownership Discovery** — "Who owns Payment Service?" → answer < 3s with confidence + evidence
2. **Impact Analysis** — "What breaks if User Auth API changes?" → Cytoscape animation, 12 services, 3 teams, risk: HIGH
3. **Bus Factor Alert** — Single-owner service health radar with Bus Factor = RED

**Target demo runtime:** 8 min presentation + 7 min live demo + 5 min Q&A = 20 min total.

---

## Non-Functional Targets (MVP)

| Requirement | Target |
|---|---|
| Ownership query latency | < 2s (p95) |
| Impact analysis (100 downstream deps) | < 10s |
| AI copilot response | < 30s (p95) |
| Concurrent users (MVP) | 50 |
| Graph-RAG accuracy on demo dataset | 88–92% |
| Uptime (demo) | 99% during business hours |

---

## Out of Scope for MVP

- Jira, Rally, Azure DevOps, Confluence, SharePoint connectors
- Datadog, New Relic, Splunk, PagerDuty integrations
- Teams Bot / IDE Plugin
- Advanced ABAC, multi-tenant isolation
- Production cloud deployment (Azure AKS — Phase 2)
- Automated release pipeline integration

---

## Security Requirements (MVP)

- Auth: Microsoft Entra ID OIDC (or simplified demo auth)
- RBAC: Admin / Engineer / Read-Only
- Audit log: every query, view, admin action, sync event
- Prompt injection detection in AI layer
- No client-confidential data in demo dataset
- Store only metadata from GitHub (no raw source code content)

---

## Configuration Philosophy

**All source paths, credentials, and provider selections are runtime-configurable — no rebuild ever needed to change them.**

| Setting | How to change |
|---|---|
| Source path for analysis | Edit `LOCAL_DOCS_PATH` in `.env` OR add/edit via Admin UI → Connectors |
| GitHub org | Edit `GITHUB_ORG` in `.env` OR edit via Admin UI → Connectors |
| Auth mode | Edit `AUTH_MODE` in `.env` (`local_jwt` or `entra_id`) |
| AI provider | Edit `AI_PROVIDER` in `.env` (`ollama`, `azure_openai`, `openai`) |
| Multiple source paths | Add connector rows via Admin UI — connector worker picks them up on next cycle |

The connector worker re-reads the `connectors` Postgres table on every sync cycle, so paths added via Admin UI take effect without a restart.

## Key Environment Variables

```env
# Auth mode (local_jwt = demo/dev; entra_id = enterprise)
AUTH_MODE=local_jwt
JWT_SECRET=<random-string>

# Demo local_jwt accounts (seeded on first run):
#   admin@graphforge.demo / graphforge2026
#   engineer@graphforge.demo / graphforge2026

# Source path for analysis (configurable — also editable in Admin UI)
LOCAL_DOCS_PATH=C:\Users\Satish.Shewale\OneDrive - ENCORA\Coforge\QC-Aug-2026\QuantumCyte\workspace_July26_phase2

# GitHub (configurable — also editable in Admin UI)
GITHUB_TOKEN=
GITHUB_ORG=

# AI Provider (switch without rebuild)
AI_PROVIDER=ollama   # ollama | azure_openai | openai
OLLAMA_MODEL=llama3.2:8b   # use mistral:7b-q4 on CPU-only laptops

# Graph DB
NEO4J_URI=bolt://localhost:7687
NEO4J_PASSWORD=graphforge2026

# Postgres
DATABASE_URL=postgresql://graphforge:graphforge2026@localhost:5432/graphforge

# App
PORT=3000
NODE_ENV=development
```

## Demo Environment

- **Runtime:** Localhost (developer laptop)
- **Demo source:** `C:\Users\Satish.Shewale\OneDrive - ENCORA\Coforge\QC-Aug-2026\QuantumCyte\workspace_July26_phase2`
- **Auth:** `AUTH_MODE=local_jwt` — no Entra ID required
- **LLM:** Ollama local — use `llama3.2:8b` (GPU) or `mistral:7b-q4` (CPU)
- **Frontend:** http://localhost:8080
- **Backend API:** http://localhost:3000
- **Neo4j Browser:** http://localhost:7474

---

## Document Index

| Document | Path | Purpose |
|---|---|---|
| Business Requirements | [docs/BRD.md](docs/BRD.md) | Full functional + non-functional requirements |
| Solution Architecture | [docs/SAD.md](docs/SAD.md) | Component architecture, data flow, deployment |
| Low-Level Design | [docs/LLD.md](docs/LLD.md) | DB schemas, API contracts, algorithm code, module breakdown |
| Locked Decisions | [docs/DECISIONS.md](docs/DECISIONS.md) | All resolved decisions — ground truth for the build |
| Open Questions | [docs/OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md) | Questions still needing resolution |

---

*GraphForge AI | CLAUDE.md | TechCon 2026 | Updated: 2026-08-12*
