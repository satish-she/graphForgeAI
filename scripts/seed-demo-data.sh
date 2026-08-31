#!/usr/bin/env bash
# GraphForge AI — Demo data seed script
# Place 3 real local projects inside data/demo-projects/ before running.
# Each sub-folder should contain: README.md, package.json/pom.xml/requirements.txt,
# CODEOWNERS (optional), openapi.yaml (optional), docs/ folder (optional).

set -euo pipefail

echo "Triggering full sync on connector-workers container..."
docker exec graphforge-connector-workers python -c "
import os, sys
sys.path.insert(0, '/app')
from connectors.local_folder_connector import LocalFolderConnector
from graph.writer import GraphWriter
writer = GraphWriter(
    os.environ['NEO4J_URI'],
    os.environ['NEO4J_USERNAME'],
    os.environ['NEO4J_PASSWORD']
)
connector = LocalFolderConnector('/app/demo-projects')
count = 0
for entity in connector.sync(mode='full'):
    writer.write(entity)
    count += 1
print(f'Done — {count} entities written')
writer.close()
"

echo "Seed complete."
