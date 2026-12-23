"""The agent's main loop.

read frame → parse → judge stability → queue reading → send in batches
          ↘ on connection errors: close, report, wait (1, 2, 4 … 30 s), reopen
heartbeat every few seconds; configuration reloaded every minute; readings kept on disk while the
server is unreachable and sent when it is back.
"""

import logging
import time
import uuid
from datetime import UTC, datetime
from decimal import Decimal

from .adapters.base import Adapter, AdapterError
from .adapters.manufacturer_api import ManufacturerApiAdapter
from .adapters.serial_port import SerialAdapter
from .adapters.simulator import SimulatorAdapter
from .adapters.tcp import TcpAdapter
from .api import AgentApi, ApiRejected, ApiUnavailable
from .offline_queue import OfflineQueue
from .parser import SIMULATOR_SETTINGS, FrameParser, ParserNotConfigured, terminator_bytes
from .stability import StabilityTracker

logger = logging.getLogger("weighbridge_agent")

BACKOFF = (1, 2, 4, 8, 16, 30)


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


class AgentService:
    def __init__(
        self,
        api: AgentApi,
        queue: OfflineQueue,
        *,
        simulator_control: str | None = None,
        heartbeat_every: float = 5,
        keepalive_every: float = 2,
        config_every: float = 60,
        adapter_factory=None,
        clock=time.monotonic,
        sleep=time.sleep,
    ):
        self.api = api
        self.queue = queue
        self.simulator_control = simulator_control
        self.heartbeat_every = heartbeat_every
        self.keepalive_every = keepalive_every
        self.config_every = config_every
        self.adapter_factory = adapter_factory or self._default_adapter
        self.clock = clock
        self.sleep = sleep

        self.config: dict | None = None
        self.config_at = 0.0
        self.parser_settings: dict = {}
        self.adapter: Adapter | None = None
        self.parser: FrameParser | None = None
        self.tracker: StabilityTracker | None = None
        self.resolution = Decimal("1")
        self.status = "RECONNECTING"
        self.message = "Starting"
        self.failures = 0
        self.retry_at = 0.0
        self.last_heartbeat = -1e9
        self.last_sent: tuple[Decimal, bool, float] | None = None
        self.events: list[dict] = [{"event": "AGENT_STARTED", "message": "Agent started.", "occurred_at": _now_iso()}]

    # ------------------------------------------------------------------ setup
    def _default_adapter(self, config: dict, parser_settings: dict) -> Adapter:
        kind = config["connection_type"]
        settings = config.get("connection_settings") or {}
        terminator = terminator_bytes(parser_settings)
        if kind in ("SERIAL", "USB_SERIAL"):
            return SerialAdapter(settings, terminator)
        if kind == "TCP":
            return TcpAdapter(settings, terminator)
        if kind == "MANUFACTURER_API":
            return ManufacturerApiAdapter(settings)
        if kind == "SIMULATOR":
            return SimulatorAdapter(self.simulator_control)
        raise AdapterError(f"Unknown connection type {kind}.")

    def _apply_config(self, config: dict) -> None:
        changed = config != self.config
        self.config = config
        self.config_at = self.clock()
        if not changed:
            return
        self._close_adapter()
        simulated = config["connection_type"] == "SIMULATOR"
        self.parser_settings = SIMULATOR_SETTINGS if simulated else config.get("parser_settings") or {}
        try:
            self.parser = FrameParser(self.parser_settings)
        except ParserNotConfigured as exc:
            self.parser = None
            self._set_status("ERROR", f"{exc} Add it on the Devices page.")
        self.tracker = StabilityTracker(config.get("stability_count", 3), Decimal(config.get("stability_tolerance_kg", "10")))
        self.resolution = Decimal(config.get("resolution_kg", "1")) or Decimal("1")

    def _set_status(self, status: str, message: str) -> None:
        if (status, message) != (self.status, self.message):
            logger.info("%s: %s", status, message)
        self.status, self.message = status, message

    def _event(self, event: str, message: str) -> None:
        self.events.append({"event": event, "message": message[:500], "occurred_at": _now_iso()})

    # ------------------------------------------------------------------ connection
    def _close_adapter(self) -> None:
        if self.adapter is not None:
            try:
                self.adapter.close()
            except Exception:  # noqa: BLE001 - closing a broken port may fail
                logger.debug("Closing the connection failed", exc_info=True)
            self.adapter = None

    def _connection_failed(self, error: Exception) -> None:
        was_connected = self.adapter is not None and self.status == "CONNECTED"
        self._close_adapter()
        delay = BACKOFF[min(self.failures, len(BACKOFF) - 1)]
        self.failures += 1
        self.retry_at = self.clock() + delay
        self._set_status("RECONNECTING", f"{error} Retrying in {delay} s.")
        self._event("DISCONNECTED" if was_connected else "RECONNECTING", f"{error} Retrying in {delay} s.")
        if self.tracker:
            self.tracker.reset()

    def _ensure_open(self) -> bool:
        if self.adapter is not None:
            return True
        if self.config is None or self.parser is None:
            return False
        if not self.config.get("is_active", True):
            self._set_status("ERROR", "This weighbridge is not active on the server.")
            return False
        if self.clock() < self.retry_at:
            return False
        adapter = self.adapter_factory(self.config, self.parser_settings)
        try:
            adapter.open()
        except AdapterError as exc:
            self._connection_failed(exc)
            return False
        self.adapter = adapter
        self.failures = 0
        self._set_status("CONNECTED", f"Reading {adapter.describe()}")
        self._event("CONNECTED", f"Connected to {adapter.describe()}.")
        return True

    # ------------------------------------------------------------------ readings
    def _handle_frame(self, frame: str) -> None:
        parsed = self.parser.parse(frame) if self.parser else None
        if parsed is None:
            return
        stable = self.tracker.update(parsed.weight_kg, parsed.device_stable)
        now = self.clock()
        if self.last_sent is not None:
            last_weight, last_stable, last_at = self.last_sent
            unchanged = abs(parsed.weight_kg - last_weight) < self.resolution and stable == last_stable
            if unchanged and now - last_at < self.keepalive_every:
                return  # nothing new to tell the server
        self.queue.push(
            {
                "reading_id": str(uuid.uuid4()),
                "weight_kg": str(parsed.weight_kg),
                "is_stable": stable,
                "device_timestamp": _now_iso(),
                "raw_frame": frame[:255],
            }
        )
        self.last_sent = (parsed.weight_kg, stable, now)

    def _flush(self) -> None:
        while True:
            batch = self.queue.peek(100)
            if not batch:
                return
            try:
                self.api.send_readings([item for _, item in batch])
            except ApiUnavailable as exc:
                self._set_status(self.status, f"Server unreachable, {len(self.queue)} reading(s) kept: {exc}")
                return
            except ApiRejected as exc:
                logger.error("Server refused readings: %s", exc)
                if exc.status in (401, 403):
                    return  # key revoked: keep the readings until a new key is configured
                self.queue.remove([row_id for row_id, _ in batch])  # malformed: do not retry forever
                return
            self.queue.remove([row_id for row_id, _ in batch])

    def _flush_events(self) -> None:
        if not self.events:
            return
        try:
            self.api.send_events(self.events[:50])
            del self.events[:50]
        except ApiUnavailable:
            self.events = self.events[-500:]
        except ApiRejected:
            self.events.clear()

    # ------------------------------------------------------------------ loop
    def step(self) -> None:
        """One pass of the loop: keep config fresh, read a frame, send what is waiting."""
        now = self.clock()
        if self.config is None or now - self.config_at >= self.config_every:
            try:
                self._apply_config(self.api.config())
            except ApiUnavailable as exc:
                self._set_status("RECONNECTING", f"Server unreachable: {exc}")
            except ApiRejected as exc:
                self._set_status("ERROR", f"The server refused the device key ({exc}).")
                raise
        if self._ensure_open():
            try:
                frame = self.adapter.read_frame(timeout=1.0)
            except AdapterError as exc:
                self._connection_failed(exc)
            else:
                if frame:
                    self._handle_frame(frame)
        else:
            self.sleep(0.5)
        self._flush()
        if self.clock() - self.last_heartbeat >= self.heartbeat_every:
            try:
                self.api.heartbeat(self.status, self.message)
                self.last_heartbeat = self.clock()
            except ApiUnavailable:
                pass
            self._flush_events()

    def run(self, should_stop=lambda: False) -> None:
        while not should_stop():
            try:
                self.step()
            except ApiRejected:
                self.sleep(30)  # wrong key: wait for an administrator, do not hammer the server
            except Exception:  # noqa: BLE001 - the agent must keep running on the weighbridge PC
                logger.exception("Unexpected error in the agent loop")
                self.sleep(2)
        self._close_adapter()
