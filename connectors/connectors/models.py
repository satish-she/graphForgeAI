"""Shared data models for connectors."""
from __future__ import annotations
from dataclasses import dataclass, field


@dataclass
class NormalizedEntity:
    type: str
    data: dict = field(default_factory=dict)
