"""Shared types, registry, and execution helpers for projection modules."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Iterable


@dataclass(frozen=True)
class ProjectionInput:
    player_id: str
    name: str
    position: str | None
    team: str | None
    games: tuple[dict, ...]


@dataclass(frozen=True)
class Component:
    key: str
    label: str
    average: float
    multiplier: float = 1.0

    def payload(self) -> dict:
        return {
            'key': self.key,
            'label': self.label,
            'average': round(self.average, 3),
            'multiplier': self.multiplier,
            'contribution': round(self.average * self.multiplier, 3),
        }


@dataclass(frozen=True)
class Algorithm:
    id: str
    name: str
    description: str
    positions: tuple[str, ...]
    function: Callable[[ProjectionInput], Iterable[Component]] | None
    source: str = 'local'

    def metadata(self) -> dict:
        return {'id': self.id, 'name': self.name, 'description': self.description,
                'positions': list(self.positions), 'source': self.source}


ALGORITHMS: dict[str, Algorithm] = {}


def register_external(algorithm_id: str, name: str, description: str, *, source: str):
    """Register an algorithm whose values are supplied outside the history engine."""
    if algorithm_id in ALGORITHMS:
        raise ValueError(f'Duplicate projection algorithm: {algorithm_id}')
    ALGORITHMS[algorithm_id] = Algorithm(
        algorithm_id, name, description, (), None, source)


def algorithms() -> list[dict]:
    return [algorithm.metadata() for algorithm in ALGORITHMS.values()]


def number(value) -> float | None:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    return None

