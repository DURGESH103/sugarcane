"""Turn one frame from the weight indicator into a weight in kilograms.

Indicators differ: the pattern, unit and decimal handling come from the device's configuration on the
server (taken from the indicator's manual). Nothing is assumed about an unknown device.
"""

import re
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

UNIT_TO_KG = {"KG": Decimal("1"), "QUINTAL": Decimal("100"), "TONNE": Decimal("1000")}

#: Frame format produced by the built-in simulator (used only for SIMULATOR devices).
SIMULATOR_SETTINGS = {
    "pattern": r"^(?P<stable>ST|US),GS,(?P<weight>[+-]?\d+)kg$",
    "unit": "KG",
    "divisor": 1,
    "stable_value": "ST",
    "terminator": "\\r\\n",
}


class ParserNotConfigured(Exception):
    """The device has no frame pattern yet; readings cannot be interpreted."""


@dataclass(frozen=True)
class ParsedFrame:
    weight_kg: Decimal
    #: The indicator's own stable flag, or None when its frames do not carry one.
    device_stable: bool | None


class FrameParser:
    def __init__(self, settings: dict):
        pattern = (settings or {}).get("pattern") or ""
        if not pattern:
            raise ParserNotConfigured("No frame pattern is configured for this device.")
        self.regex = re.compile(pattern)
        if "weight" not in self.regex.groupindex:
            raise ParserNotConfigured("The frame pattern has no (?P<weight>...) group.")
        self.factor = UNIT_TO_KG.get(str(settings.get("unit", "KG")).upper(), Decimal("1"))
        self.divisor = Decimal(int(settings.get("divisor", 1) or 1))
        self.stable_value = str(settings.get("stable_value", ""))

    def parse(self, frame: str) -> ParsedFrame | None:
        """Return the weight, or None when the frame is not a weight frame (noise, status line…)."""
        match = self.regex.search(frame.strip())
        if not match:
            return None
        raw = match.group("weight").replace(" ", "")
        try:
            weight = Decimal(raw) / self.divisor * self.factor
        except (InvalidOperation, ValueError):
            return None
        stable = None
        if "stable" in self.regex.groupindex and self.stable_value:
            stable = (match.group("stable") or "") == self.stable_value
        return ParsedFrame(weight.quantize(Decimal("0.001")), stable)


def terminator_bytes(settings: dict) -> bytes:
    """'\\r\\n' as written in the configuration → the real bytes."""
    text = str((settings or {}).get("terminator") or "\\r\\n")
    return text.encode().decode("unicode_escape").encode("latin-1") or b"\n"
