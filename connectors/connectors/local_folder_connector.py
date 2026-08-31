"""Local folder connector — ingests PDF, DOCX, PPTX, XLSX, Markdown, JSON, YAML."""
from __future__ import annotations
import json
import logging
import time
from pathlib import Path
from typing import Iterator

import yaml

from connectors.models import NormalizedEntity
from graph.constants import DEFAULT_CLASSIFICATION, MAX_PDF_PAGES, MAX_SPREADSHEET_ROWS

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Module-level constants
# ---------------------------------------------------------------------------
SUPPORTED_EXTENSIONS = {".pdf", ".docx", ".pptx", ".xlsx", ".md", ".json", ".yaml", ".yml"}
SKIP_DIRS = {"node_modules", ".git", "__pycache__", "dist", "build", ".venv", "venv"}
MANIFEST_FILES = ["package.json", "pom.xml", "requirements.txt", "go.mod", "build.gradle"]
OPENAPI_FILES = ["openapi.yaml", "openapi.json", "swagger.yaml", "swagger.json"]
README_FILES = ["README.md", "readme.md", "Readme.md"]
CODEOWNERS_FILES = ["CODEOWNERS", ".github/CODEOWNERS"]


class LocalFolderConnector:
    def __init__(self, root_path: str) -> None:
        self.root = Path(root_path)

    def sync(self, mode: str = "full") -> Iterator[NormalizedEntity]:
        if not self.root.exists():
            logger.error("Source path does not exist: %s", self.root)
            return
        sub_dirs = [p for p in self.root.iterdir() if p.is_dir() and p.name not in SKIP_DIRS]
        if sub_dirs:
            for project_dir in sub_dirs:
                logger.info("Ingesting project: %s", project_dir.name)
                yield from self._ingest_project(project_dir, mode=mode)
        else:
            logger.info("Ingesting root as single project: %s", self.root.name)
            yield from self._ingest_project(self.root, mode=mode)

    def _iter_candidate_files(self, project: Path, mode: str = "full") -> list[Path]:
        now = time.time()
        cutoff = now - (7 * 24 * 60 * 60)
        files: list[Path] = []
        for path in project.rglob("*"):
            if not path.is_file():
                continue
            if path.suffix.lower() not in SUPPORTED_EXTENSIONS:
                continue
            if any(skip in path.parts for skip in SKIP_DIRS):
                continue
            if mode == "incremental" and path.stat().st_mtime < cutoff:
                continue
            files.append(path)
        return files

    def _ingest_project(self, project: Path, mode: str = "full") -> Iterator[NormalizedEntity]:
        yield from self._parse_manifests(project)
        yield from self._parse_openapi(project)
        yield from self._parse_readme(project)
        yield from self._parse_codeowners(project)
        yield from self._walk_documents(project, mode=mode)

    def _parse_manifests(self, project: Path) -> Iterator[NormalizedEntity]:
        for mf in MANIFEST_FILES:
            path = project / mf
            if not path.exists():
                continue
            if mf == "package.json":
                try:
                    data = json.loads(path.read_text(encoding="utf-8"))
                    deps = list(data.get("dependencies", {}).keys()) + list(data.get("devDependencies", {}).keys())
                    yield NormalizedEntity(
                        type="ServiceManifest",
                        data={
                            "project": project.name,
                            "source": "package.json",
                            "dependencies": deps,
                            "name": data.get("name", project.name),
                        },
                    )
                except (json.JSONDecodeError, OSError) as e:
                    logger.debug("Could not parse %s: %s", path, e)
            else:
                yield NormalizedEntity(
                    type="ServiceManifest",
                    data={"project": project.name, "source": mf, "name": project.name, "dependencies": []},
                )

    def _parse_openapi(self, project: Path) -> Iterator[NormalizedEntity]:
        for name in OPENAPI_FILES:
            path = project / name
            if not path.exists():
                continue
            try:
                text = path.read_text(encoding="utf-8")
                spec = yaml.safe_load(text) if name.endswith((".yaml", ".yml")) else json.loads(text)
                if not isinstance(spec, dict):
                    continue
                paths = list((spec.get("paths") or {}).keys())
                yield NormalizedEntity(
                    type="APISpec",
                    data={
                        "project": project.name,
                        "title": (spec.get("info") or {}).get("title", project.name),
                        "paths": paths[:50],
                    },
                )
            except (yaml.YAMLError, json.JSONDecodeError, OSError) as e:
                logger.debug("Could not parse %s: %s", path, e)

    def _parse_readme(self, project: Path) -> Iterator[NormalizedEntity]:
        for name in README_FILES:
            path = project / name
            if path.exists():
                try:
                    content = path.read_text(encoding="utf-8", errors="replace")
                    yield NormalizedEntity(
                        type="Document",
                        data={
                            "id": f"local:{project.name}:README",
                            "title": f"{project.name} README",
                            "source_path": str(path),
                            "content": content[:5000],
                            "classification": DEFAULT_CLASSIFICATION,
                        },
                    )
                except OSError as e:
                    logger.warning("Could not read README for %s: %s", project.name, e)
                return

    def _parse_codeowners(self, project: Path) -> Iterator[NormalizedEntity]:
        for rel in CODEOWNERS_FILES:
            path = project / rel
            if not path.exists():
                continue
            try:
                for line in path.read_text(encoding="utf-8").splitlines():
                    line = line.strip()
                    if not line or line.startswith("#"):
                        continue
                    parts = line.split()
                    if len(parts) >= 2:
                        yield NormalizedEntity(
                            type="CODEOWNER_RULE",
                            data={"repo_id": f"local:{project.name}", "path": parts[0], "owners": parts[1:]},
                        )
            except OSError as e:
                logger.warning("Could not read CODEOWNERS for %s: %s", project.name, e)

    def _walk_documents(self, project: Path, mode: str = "full") -> Iterator[NormalizedEntity]:
        for path in self._iter_candidate_files(project, mode=mode):
            try:
                content = self._extract_text(path)
                if content and content.strip():
                    yield NormalizedEntity(
                        type="Document",
                        data={
                            "id": f"local:{project.name}:{path.relative_to(project).as_posix()}",
                            "title": path.name,
                            "source_path": str(path),
                            "content": content[:8000],
                            "classification": DEFAULT_CLASSIFICATION,
                        },
                    )
            except Exception as e:
                logger.debug("Could not parse %s: %s", path, e)

    def _extract_text(self, path: Path) -> str:
        suffix = path.suffix.lower()
        if suffix == ".pdf":
            try:
                import pdfplumber
                with pdfplumber.open(path) as pdf:
                    return "\n".join(p.extract_text() or "" for p in pdf.pages[:MAX_PDF_PAGES])
            except Exception as e:
                logger.debug("PDF parse failed %s: %s", path, e)
                return ""
        if suffix == ".docx":
            try:
                from docx import Document
                doc = Document(str(path))
                return "\n".join(p.text for p in doc.paragraphs)
            except Exception as e:
                logger.debug("DOCX parse failed %s: %s", path, e)
                return ""
        if suffix == ".pptx":
            try:
                from pptx import Presentation
                prs = Presentation(str(path))
                texts = []
                for slide in prs.slides:
                    for shape in slide.shapes:
                        if hasattr(shape, "text") and shape.text:
                            texts.append(shape.text)
                return "\n".join(texts)
            except Exception as e:
                logger.debug("PPTX parse failed %s: %s", path, e)
                return ""
        if suffix == ".xlsx":
            try:
                import openpyxl
                wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
                texts = []
                for ws in wb.worksheets:
                    for row in ws.iter_rows(values_only=True):
                        texts.append(" ".join(str(c) for c in row if c is not None))
                return "\n".join(texts[:MAX_SPREADSHEET_ROWS])
            except Exception as e:
                logger.debug("XLSX parse failed %s: %s", path, e)
                return ""
        if suffix in {".md", ".json", ".yaml", ".yml"}:
            return path.read_text(encoding="utf-8", errors="replace")
        return ""
