"""A pretend indicator for testing and training, never for real weighments.

It moves towards a target weight like a vehicle driving on, wobbles for a moment, then settles and
reports a stable reading. The target is read from a small JSON control file, e.g.
``{"weight_kg": 24560}``, so tests (or a trainer) can "drive a vehicle on" by writing that file.
Frames look like ``ST,GS,+24560kg`` (stable) or ``US,GS,+18210kg`` (unstable).
"""

import json
import random
import time
from pathlib import Path

from .base import Adapter, AdapterError


class SimulatorAdapter(Adapter):
    name = "simulator"

    def __init__(self, control_file: str | Path | None, interval: float = 0.25, settle_seconds: float = 1.5, seed=None):
        self.control_file = Path(control_file) if control_file else None
        self.interval = interval
        self.settle_seconds = settle_seconds
        self.random = random.Random(seed)  # noqa: S311 - simulated scale noise, not security
        self.current = 0.0
        self.target = 0.0
        self.reached_at: float | None = time.monotonic()
        self.opened = False

    def describe(self) -> str:
        return f"simulator ({self.control_file or 'empty scale'})"

    def open(self) -> None:
        self.opened = True

    def _read_target(self) -> float:
        if not self.control_file or not self.control_file.exists():
            return 0.0
        try:
            data = json.loads(self.control_file.read_text(encoding="utf-8") or "{}")
        except (OSError, ValueError):
            return self.target
        if data.get("fail"):
            raise AdapterError("Simulated cable fault.")
        return float(data.get("weight_kg", 0))

    def read_frame(self, timeout: float) -> str | None:
        if not self.opened:
            raise AdapterError("Simulator not started.")
        time.sleep(min(self.interval, timeout))
        target = self._read_target()
        if target != self.target:
            self.target = target
            self.reached_at = None
        gap = self.target - self.current
        if abs(gap) > 50:
            self.current += gap * 0.6  # vehicle rolling on or off
            weight, stable = self.current + self.random.uniform(-40, 40), False
        else:
            self.current = self.target
            if self.reached_at is None:
                self.reached_at = time.monotonic()
            settled = time.monotonic() - self.reached_at >= self.settle_seconds
            weight = self.target if settled else self.target + self.random.choice((-20, -10, 10, 20))
            stable = settled
        weight = max(0.0, weight)  # a real indicator shows zero, not noise, on an empty platform
        return f"{'ST' if stable else 'US'},GS,{int(round(weight / 10) * 10):+d}kg"

    def close(self) -> None:
        self.opened = False
