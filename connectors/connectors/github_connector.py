"""GitHub connector — ingests repos, commits, PRs, contributors, CODEOWNERS and manifest dependencies."""
from __future__ import annotations
import json
import logging
import os
import re
from typing import Iterator
from github import Github, GithubException
from github.Repository import Repository
from connectors.models import NormalizedEntity

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Module-level constants
# ---------------------------------------------------------------------------
CODEOWNERS_PATHS = ["CODEOWNERS", ".github/CODEOWNERS", "docs/CODEOWNERS"]
MANIFEST_FILES = ["package.json", "go.mod", "requirements.txt", "pom.xml", "build.gradle", "build.gradle.kts"]
MAX_COMMITS_PER_REPO = int(os.getenv("GITHUB_MAX_COMMITS", "100"))
MAX_PRS_PER_REPO = int(os.getenv("GITHUB_MAX_PRS", "50"))


def extract_manifest_dependencies(filename: str, content: str) -> list[str]:
    """Return dependency names for common language manifests."""
    text = (content or '').strip()
    if not text:
        return []

    lower_name = (filename or '').lower()

    if lower_name == 'package.json':
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            return []
        deps: list[str] = []
        for key in ('dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'):
            deps.extend(str(name) for name in (data.get(key) or {}).keys())
        return deps

    if lower_name == 'go.mod':
        deps: list[str] = []
        in_block = False
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith('//'):
                continue
            if stripped.startswith('require ('):
                in_block = True
                continue
            if in_block and stripped == ')':
                in_block = False
                continue
            if stripped.startswith('require '):
                parts = stripped.split()
                if len(parts) >= 2 and parts[1] != '(':
                    deps.append(parts[1])
                    continue
            if in_block:
                parts = stripped.split()
                if len(parts) >= 2:
                    deps.append(parts[0])
        return deps

    if lower_name == 'requirements.txt':
        deps: list[str] = []
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith('#'):
                continue
            deps.append(stripped.split(';', 1)[0].strip())
        return deps

    if lower_name.endswith('.xml') and 'pom' in lower_name:
        try:
            import xml.etree.ElementTree as ET
            root = ET.fromstring(text)
            ns = {'m': root.tag.split('}')[0].lstrip('{')} if '}' in root.tag else {}
            deps: list[str] = []
            for dep in root.iterfind('.//m:dependency', ns) if ns else root.iterfind('.//dependency'):
                group = dep.find('m:groupId', ns) if ns else dep.find('groupId')
                artifact = dep.find('m:artifactId', ns) if ns else dep.find('artifactId')
                if group is not None and artifact is not None:
                    deps.append(f"{group.text}:{artifact.text}")
            return deps
        except Exception:
            return []

    if lower_name.startswith('build.gradle'):
        deps: list[str] = []
        for line in text.splitlines():
            stripped = line.strip()
            if 'implementation ' in stripped or 'api ' in stripped or 'compile ' in stripped:
                value = stripped.split(' ', 1)[1].strip().strip('"\'')
                if value:
                    deps.append(value)
        return deps

    return []


def parse_github_repo_url(raw_value: str) -> tuple[str, str | None]:
    """Return (owner, repo_name) from a GitHub URL or owner value."""
    value = (raw_value or '').strip().strip('/')
    if not value:
        raise ValueError('GitHub owner or repo URL is required.')

    if '://' in value:
        match = re.match(r'^https?://github\.com/([^/]+)/?([^/?#]+)?/?$', value)
        if match:
            owner, repo_name = match.groups()
            return owner, repo_name or None
    elif value.startswith('git@github.com:'):
        match = re.match(r'^git@github\.com:([^/]+)/?([^/.]+)?(?:\.git)?$', value)
        if match:
            owner, repo_name = match.groups()
            return owner, repo_name or None

    if '/' in value:
        parts = [part for part in value.split('/') if part]
        if len(parts) >= 2:
            return parts[0], parts[1]

    return value, None


class GitHubConnector:
    def __init__(self, token: str | None, org_name: str, repo_name: str | None = None) -> None:
        self.client = Github(token or None)
        self.owner_name = org_name
        self.repo_name = repo_name
        self.owner = self._resolve_owner(org_name)
        self.repo = self._resolve_repo() if repo_name else None

    def _resolve_owner(self, owner_name: str):
        try:
            return self.client.get_organization(owner_name)
        except GithubException as e:
            if e.status == 404:
                try:
                    return self.client.get_user(owner_name)
                except GithubException:
                    raise
            raise

    def _resolve_repo(self):
        if not self.repo_name:
            return None
        full_name = f"{self.owner_name}/{self.repo_name}"
        try:
            return self.client.get_repo(full_name)
        except GithubException as e:
            logger.warning("Failed to resolve GitHub repo %s: %s", full_name, e)
            raise

    def sync(self, mode: str = "incremental") -> Iterator[NormalizedEntity]:
        repos = [self.repo] if self.repo else list(self.owner.get_repos())
        for repo in repos:
            try:
                yield self._transform_repo(repo)
                yield from self._sync_contributors(repo)
                yield from self._sync_commits(repo, mode)
                yield from self._sync_pull_requests(repo, mode)
                yield from self._parse_codeowners(repo)
                yield from self._parse_manifests(repo)
            except GithubException as e:
                logger.warning("Skipping repo %s due to error: %s", repo.full_name, e)

    def _transform_repo(self, repo: Repository) -> NormalizedEntity:
        return NormalizedEntity(
            type="Repository",
            data={
                "id": f"github:{repo.full_name}",
                "name": repo.name,
                "full_name": repo.full_name,
                "url": repo.html_url,
                "default_branch": repo.default_branch,
                "language": repo.language,
                "visibility": "private" if repo.private else "public",
                "stars": repo.stargazers_count,
                "last_commit_at": repo.pushed_at.isoformat() if repo.pushed_at else None,
            },
        )

    def _sync_contributors(self, repo: Repository) -> Iterator[NormalizedEntity]:
        try:
            for contributor in repo.get_contributors():
                yield NormalizedEntity(
                    type="Engineer",
                    data={
                        "id": f"github:user:{contributor.login}",
                        "name": contributor.name or contributor.login,
                        "github_handle": contributor.login,
                        "email": contributor.email,
                    },
                )
        except GithubException as e:
            logger.warning("Contributors sync failed for %s: %s", repo.full_name, e)

    def _sync_commits(self, repo: Repository, mode: str) -> Iterator[NormalizedEntity]:
        try:
            for commit in list(repo.get_commits())[:MAX_COMMITS_PER_REPO]:
                yield NormalizedEntity(
                    type="Commit",
                    data={
                        "sha": commit.sha,
                        "message": (commit.commit.message or "")[:500],
                        "author_id": f"github:user:{commit.author.login}" if commit.author else None,
                        "timestamp": commit.commit.author.date.isoformat() if commit.commit.author else None,
                        "repository_id": f"github:{repo.full_name}",
                    },
                )
        except GithubException as e:
            logger.warning("Commits sync failed for %s: %s", repo.full_name, e)

    def _sync_pull_requests(self, repo: Repository, mode: str) -> Iterator[NormalizedEntity]:
        try:
            state = "all" if mode == "full" else "closed"
            for pr in list(repo.get_pulls(state=state, sort="updated", direction="desc"))[:MAX_PRS_PER_REPO]:
                pr_id = f"github:{repo.full_name}:pr:{pr.number}"
                yield NormalizedEntity(
                    type="PullRequest",
                    data={
                        "id": pr_id,
                        "title": pr.title,
                        "state": pr.state,
                        "author_id": f"github:user:{pr.user.login}" if pr.user else None,
                        "merged_at": pr.merged_at.isoformat() if pr.merged_at else None,
                        "repository_id": f"github:{repo.full_name}",
                    },
                )
                # P1-1: Extract reviewer activity to boost ownership confidence scoring
                yield from self._sync_pr_reviews(repo, pr, pr_id)
        except GithubException as e:
            logger.warning("PR sync failed for %s: %s", repo.full_name, e)

    def _sync_pr_reviews(self, repo: Repository, pr, pr_id: str) -> Iterator[NormalizedEntity]:
        try:
            for review in pr.get_reviews():
                if not review.user:
                    continue
                yield NormalizedEntity(
                    type="PullRequestReview",
                    data={
                        "reviewer_id": f"github:user:{review.user.login}",
                        "pr_id": pr_id,
                        "repository_id": f"github:{repo.full_name}",
                        "state": review.state,
                    },
                )
        except GithubException as e:
            logger.warning("PR review sync failed for %s#%s: %s", repo.full_name, pr.number, e)

    def _parse_codeowners(self, repo: Repository) -> Iterator[NormalizedEntity]:
        for path in CODEOWNERS_PATHS:
            try:
                content = repo.get_contents(path)
                for line in content.decoded_content.decode(errors="replace").splitlines():
                    line = line.strip()
                    if not line or line.startswith("#"):
                        continue
                    parts = line.split()
                    if len(parts) < 2:
                        continue
                    yield NormalizedEntity(
                        type="CODEOWNER_RULE",
                        data={
                            "repo_id": f"github:{repo.full_name}",
                            "path": parts[0],
                            "owners": parts[1:],
                        },
                    )
                return
            except GithubException:
                continue

    def _parse_manifests(self, repo: Repository) -> Iterator[NormalizedEntity]:
        try:
            tree = repo.get_git_tree(repo.default_branch, recursive=True)
        except GithubException:
            return

        seen: set[str] = set()
        for item in tree.tree:
            if item.type != "blob":
                continue
            filename = item.path.split('/')[-1].lower()
            if filename not in {name.lower() for name in MANIFEST_FILES}:
                continue
            if item.path in seen:
                continue
            seen.add(item.path)
            try:
                content = repo.get_contents(item.path)
                if isinstance(content, list):
                    continue
                text = content.decoded_content.decode(errors="replace")
            except (GithubException, OSError, UnicodeDecodeError):
                continue

            deps = extract_manifest_dependencies(item.path.split('/')[-1], text)
            if not deps:
                continue

            yield NormalizedEntity(
                type="ServiceManifest",
                data={
                    "repo_id": f"github:{repo.full_name}",
                    "project": repo.full_name,
                    "name": repo.name,
                    "source": item.path,
                    "dependencies": deps,
                },
            )
