#!/usr/bin/env bash
# Pull required Ollama models for the demo environment
set -euo pipefail

echo "Pulling LLM model: llama3.2:8b"
docker exec graphforge-ollama ollama pull llama3.2:8b

echo "Pulling embedding model: nomic-embed-text"
docker exec graphforge-ollama ollama pull nomic-embed-text

echo "All models ready."
