# GraphForge AI

**Enterprise Engineering Intelligence Platform**

Turn your engineering org's scattered knowledge — GitHub repos, wikis, APIs, local docs — into a living knowledge graph with AI-powered Q&A, ownership intelligence, and impact analysis.

---

## What It Does

| Capability | Description |
|---|---|
| **Knowledge Graph** | Ingests repos, services, APIs, teams, docs → Neo4j graph |
| **Ownership Intel** | Confidence-scored owners (CODEOWNERS + commits + PR reviews + org chart) |
| **Impact Analysis** | "If service X goes down, what breaks?" — multi-hop graph traversal |
| **Engineering Health Score** | A/B/C/D/F per service: Ownership + Docs + Dep Risk + Bus Factor + Test Cov |
| **Graph-RAG Copilot** | Ask in plain English; answer grounded in graph + doc embeddings with citations |
| **Graph Explorer** | Visual interactive graph of all services, APIs, repos, teams |

---

## Stack

- **Graph DB**: Neo4j 5.20 Community
- **Relational + Vector**: PostgreSQL 15 + pgvector
- **API**: Node.js + TypeScript + Fastify
- **Frontend**: React + Vite + Tailwind CSS + Recharts + Cytoscape.js
- **Connectors**: Python (GitHub API + local folder)
- **AI**: Ollama (local, default) — swappable to Azure OpenAI or OpenAI
- **Infra**: Docker Compose

---

## Quick Start

### Prerequisites

- Docker Desktop running
- ~8 GB RAM free (Neo4j 1 GB + Postgres 512 MB + Ollama model 4–8 GB)

### 1. Configure

```bash
# .env is pre-configured for the demo dataset.
# Edit if you need to point at a different source folder or change auth.
notepad .env
```

### 2. Start

```bash
docker compose up --build
```

First run pulls images and builds containers (~5–10 min). Subsequent starts are fast.

### 3. Pull the AI Model (first time only)

While containers start, pull the LLM into Ollama:

```bash
docker exec graphforge-ollama ollama pull llama3.2:3b
docker exec graphforge-ollama ollama pull nomic-embed-text
```

> **CPU-only laptop tip**: `llama3.2:3b` or `phi3-mini` are faster than 7B+ models.

### 4. Open

| Service | URL |
|---|---|
| **App UI** | http://localhost:8080 |
| **API** | http://localhost:3000/api/v1/health |
| **Neo4j Browser** | http://localhost:7474 (neo4j / graphforge2026) |

### 5. Run a Connector Sync

The connector-workers container runs automatically and seeds the graph.
Watch logs:

```bash
docker compose logs -f connector-workers
```

---

## Demo Login

```
Email:    admin@graphforge.demo
Password: graphforge2026
```

---

## Configuration

Everything is runtime-configurable — **no rebuild needed** to change source paths, GitHub org, auth mode, or AI provider.

### Key `.env` Variables

| Variable | Default | Description |
|---|---|---|
| `AUTH_MODE` | `local_jwt` | `local_jwt` (demo) or `entra_id` (enterprise) |
| `LOCAL_DOCS_PATH` | QuantumCyte workspace | Local folder to ingest |
| `AI_PROVIDER` | `ollama` | `ollama`, `azure_openai`, or `openai` |
| `OLLAMA_MODEL` | `llama3.2:3b` | Any model available in your Ollama instance |
| `GITHUB_TOKEN` | _(empty)_ | GitHub PAT — leave empty to skip GitHub connector |
| `GITHUB_ORG` | _(empty)_ | GitHub org name |

### Changing Sources Without Restart

1. Open Admin UI → Connectors
2. Edit the path or add a new connector row
3. Next sync cycle picks it up automatically

---

## Project Structure

```
graphForgeAI/
├── backend/          # Node.js/TypeScript API (Fastify)
│   ├── src/
│   │   ├── routes/   # services, graph, chat, admin, health
│   │   ├── ai/       # provider factory + Ollama provider
│   │   ├── db/       # Neo4j + Postgres drivers
│   │   └── config.ts # Zod-validated env schema
│   └── Dockerfile
├── frontend/         # React + Vite + Tailwind
│   ├── src/
│   │   ├── pages/    # Dashboard, Services, ServiceDetail, GraphExplorer, Chat, Admin
│   │   ├── lib/api.ts
│   │   └── App.tsx
│   └── Dockerfile
├── connectors/       # Python connector workers
│   ├── connectors/
│   │   ├── github_connector.py
│   │   ├── local_folder_connector.py
│   │   └── models.py
│   ├── graph/writer.py
│   └── main.py
├── infra/
│   └── postgres/init/  # DB schema SQL
├── docs/
│   ├── BRD.md
│   ├── SAD.md
│   ├── LLD.md
│   ├── DECISIONS.md
│   └── OPEN_QUESTIONS.md
├── docker-compose.yml
├── .env              # Runtime config (not committed)
├── .env.example      # Template
└── CLAUDE.md         # Project intelligence for AI assistants
```

---

## Health Score Algorithm

```
Health Score = Ownership(30%) + Docs(20%) + Dep Risk(20%) + Bus Factor(15%) + Test Coverage(15%)

Grade:  A ≥ 85   B ≥ 70   C ≥ 55   D ≥ 40   F < 40
```

## Ownership Confidence Algorithm

```
Ownership = CODEOWNERS(40%) + Top committer 90d(25%) + PR reviewer majority(20%) + Org chart(15%)
```

---

## Stopping

```bash
docker compose down          # stop containers, keep data
docker compose down -v       # stop + delete all data volumes
```

---

## TechCon 2026 — Demo Notes

- **Demo dataset**: QuantumCyte workspace (`workspace_July26_phase2`) — mounted read-only into connector container
- **Connector bootstrap**: On first run, seeds Postgres `connectors` table from env vars; subsequent syncs read from the table so Admin UI changes take effect without restart
- **Health history**: Pre-seeded with 14-day trend data for a realistic dashboard
- **Auth**: `local_jwt` mode — no external identity provider dependency during demo
