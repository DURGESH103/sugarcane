"""HTTPS client for the SugarCane Connect weighbridge agent API (standard library only)."""

import json
import ssl
import urllib.error
import urllib.request

from . import __version__


class ApiUnavailable(Exception):
    """The server could not be reached; the agent keeps readings locally and retries."""


class ApiRejected(Exception):
    """The server refused the request (for example a revoked device key). Not retried blindly."""

    def __init__(self, status: int, message: str):
        super().__init__(f"HTTP {status}: {message}")
        self.status = status


class AgentApi:
    def __init__(self, base_url: str, device_key: str, timeout: float = 10, verify_tls: bool = True):
        if not device_key:
            raise ValueError("The device key is missing. Set WEIGHBRIDGE_AGENT_KEY.")
        self.base = base_url.rstrip("/") + "/weighbridge/agent/"
        self.key = device_key
        self.timeout = timeout
        self.context = None if verify_tls else ssl._create_unverified_context()  # noqa: S323 - opt-in for lab use

    def _request(self, method: str, path: str, body: dict | None = None) -> dict:
        data = json.dumps(body, default=str).encode() if body is not None else None
        request = urllib.request.Request(  # noqa: S310 - the URL is the configured server
            self.base + path,
            data=data,
            method=method,
            headers={
                "Authorization": f"Device {self.key}",
                "Content-Type": "application/json",
                "User-Agent": f"SugarCaneConnect-WeighbridgeAgent/{__version__}",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout, context=self.context) as response:  # noqa: S310
                return json.loads(response.read() or b"{}").get("data", {})
        except urllib.error.HTTPError as exc:
            if exc.code in (429, 502, 503, 504):
                raise ApiUnavailable(f"Server busy (HTTP {exc.code}).") from exc
            try:
                message = json.loads(exc.read()).get("error", {}).get("message", "")
            except Exception:  # noqa: BLE001 - best effort
                message = ""
            raise ApiRejected(exc.code, message or exc.reason) from exc
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as exc:
            raise ApiUnavailable(str(exc)) from exc

    def config(self) -> dict:
        return self._request("GET", "config/")

    def send_readings(self, readings: list[dict]) -> dict:
        return self._request("POST", "readings/", {"readings": readings})

    def heartbeat(self, status: str, message: str = "") -> dict:
        return self._request("POST", "heartbeat/", {"status": status, "message": message[:300], "version": __version__})

    def send_events(self, events: list[dict]) -> dict:
        return self._request("POST", "events/", {"events": events})
