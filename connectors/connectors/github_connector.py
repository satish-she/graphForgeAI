"""GitHub connector — ingests repos, commits, PRs, contributors, CODEOWNERS."""
from __future__ import annotations
import logging
import os
from typing import Iterator
from github import Github, GithubException
from github.Repository import Repository
from connectors.models import NormalizedEntity

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Module-level constants
# ---------------------------------------------------------------------------
CODEOWNERS_PATHS = ["CODEOWNERS", ".github/CODEOWNERS", "docs/CODEOWNERS"]
MAX_COMMITS_PER_REPO = int(os.getenv("GITHUB_MAX_COMMITS", "100"))
MAX_PRS_PER_REPO = int(os.getenv("GITHUB_MAX_PRS", "50"))


class GitHubConnector:
    def __init__(self, token: str | None, org_name: str) -> None:
        self.client = Github(token or None)
        self.owner_name = org_name
        self.owner = self._resolve_owner(org_name)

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

    def sync(self, mode: str = "incremental") -> Iterator[NormalizedEntity]:
        for repo in self.owner.get_repos():
            try:
                yield self._transform_repo(repo)
                yield from self._sync_contributors(repo)
                yield from self._sync_commits(repo, mode)
                yield from self._sync_pull_requests(repo, mode)
                yield from self._parse_codeowners(repo)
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
