"""Placeholder for weighbridges that are read through the manufacturer's own software or API.

Each manufacturer's API is different (authentication, endpoints, response format). This adapter is
deliberately not guessed: once the manufacturer's documentation is available, implement
``read_frame`` to return one weight frame per call, matching the device's configured frame pattern.
Until then it refuses to start, so nothing is read from an unknown interface.
"""

from .base import Adapter, AdapterError


class ManufacturerApiAdapter(Adapter):
    name = "manufacturer-api"

    def __init__(self, settings: dict):
        self.settings = settings

    def describe(self) -> str:
        return f"manufacturer API {self.settings.get('url')}"

    def open(self) -> None:
        raise AdapterError(
            "The manufacturer API adapter is not implemented for this weighbridge yet. "
            "Use the serial or TCP connection, or provide the manufacturer's API documentation."
        )

    def read_frame(self, timeout: float) -> str | None:  # pragma: no cover - never opened
        raise AdapterError("Not implemented.")

    def close(self) -> None:
        return None
