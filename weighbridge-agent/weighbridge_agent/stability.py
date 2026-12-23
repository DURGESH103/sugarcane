"""Decide whether the weight has settled: N consecutive readings within a tolerance (and the
indicator's own stable flag, when its frames carry one)."""

from collections import deque
from decimal import Decimal


class StabilityTracker:
    def __init__(self, count: int, tolerance_kg: Decimal):
        self.count = max(1, int(count))
        self.tolerance = Decimal(tolerance_kg)
        self.window: deque[Decimal] = deque(maxlen=self.count)

    def update(self, weight: Decimal, device_stable: bool | None) -> bool:
        if device_stable is False:
            self.window.clear()
            self.window.append(weight)
            return False
        self.window.append(weight)
        if len(self.window) < self.count:
            return False
        return max(self.window) - min(self.window) <= self.tolerance

    def reset(self) -> None:
        self.window.clear()
