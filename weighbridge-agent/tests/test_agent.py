"""Agent tests: no hardware and no server needed (fake ports, a local TCP server, a fake API)."""

import json
import socket
import threading
from decimal import Decimal

import pytest

from weighbridge_agent.adapters.base import AdapterError, LineBuffer
from weighbridge_agent.adapters.manufacturer_api import ManufacturerApiAdapter
from weighbridge_agent.adapters.serial_port import SerialAdapter
from weighbridge_agent.adapters.simulator import SimulatorAdapter
from weighbridge_agent.adapters.tcp import TcpAdapter
from weighbridge_agent.api import ApiRejected, ApiUnavailable
from weighbridge_agent.offline_queue import OfflineQueue
from weighbridge_agent.parser import SIMULATOR_SETTINGS, FrameParser, ParserNotConfigured, terminator_bytes
from weighbridge_agent.service import AgentService
from weighbridge_agent.stability import StabilityTracker


# --------------------------------------------------------------------------- parsing
def test_parser_reads_weight_unit_divisor_and_stable_flag():
    parser = FrameParser({"pattern": r"(?P<stable>ST|US),GS,(?P<weight>[+-]?\d+)", "unit": "KG", "divisor": 10, "stable_value": "ST"})
    frame = parser.parse("ST,GS,+0245600")
    assert frame.weight_kg == Decimal("24560.000") and frame.device_stable is True
    assert parser.parse("US,GS,+0012340").device_stable is False
    assert parser.parse("garbage") is None
    tonnes = FrameParser({"pattern": r"(?P<weight>\d+\.\d+) t", "unit": "TONNE"})
    assert tonnes.parse("24.56 t").weight_kg == Decimal("24560.000")
    assert tonnes.parse("24.56 t").device_stable is None


def test_an_unconfigured_device_is_never_guessed():
    with pytest.raises(ParserNotConfigured):
        FrameParser({})
    with pytest.raises(ParserNotConfigured):
        FrameParser({"pattern": r"(\d+)"})


def test_terminators_and_framing():
    assert terminator_bytes({"terminator": "\\r\\n"}) == b"\r\n"
    buffer = LineBuffer(b"\r\n")
    assert buffer.feed(b"\x02ST,GS,+100kg\x03\r\nUS,GS") == ["ST,GS,+100kg"]
    assert buffer.feed(b",+200kg\r\n") == ["US,GS,+200kg"]


def test_stability_needs_steady_readings_and_respects_the_indicator():
    tracker = StabilityTracker(3, Decimal("10"))
    assert [tracker.update(Decimal(w), None) for w in ("24500", "24505", "24510")] == [False, False, True]
    assert tracker.update(Decimal("24600"), None) is False  # moved more than the tolerance
    assert tracker.update(Decimal("24600"), False) is False  # indicator says still moving


# --------------------------------------------------------------------------- adapters
class FakeSerial:
    def __init__(self, chunks):
        self.chunks = list(chunks)
        self.closed = False

    def read(self, size):
        if not self.chunks:
            return b""
        chunk = self.chunks.pop(0)
        if isinstance(chunk, Exception):
            raise chunk
        return chunk

    def close(self):
        self.closed = True


def test_serial_adapter_frames_and_errors():
    port = FakeSerial([b"ST,GS,+24560kg\r\nST,GS,+24", b"570kg\r\n", OSError("device unplugged")])
    adapter = SerialAdapter({"port": "COM3", "baudrate": 9600}, b"\r\n", serial_factory=lambda **kw: port)
    adapter.open()
    assert adapter.read_frame(1) == "ST,GS,+24560kg"
    assert adapter.read_frame(1) == "ST,GS,+24570kg"
    with pytest.raises(AdapterError, match="unplugged"):
        adapter.read_frame(1)
    adapter.close()
    assert port.closed


def test_tcp_adapter_against_a_local_indicator():
    server = socket.socket()
    server.bind(("127.0.0.1", 0))
    server.listen(1)

    def indicator():
        conn, _ = server.accept()
        conn.sendall(b"ST,GS,+8120kg\r\n")
        conn.close()

    threading.Thread(target=indicator, daemon=True).start()
    adapter = TcpAdapter({"host": "127.0.0.1", "port": server.getsockname()[1]}, b"\r\n")
    adapter.open()
    assert adapter.read_frame(2) == "ST,GS,+8120kg"
    with pytest.raises(AdapterError):
        while True:
            adapter.read_frame(2)
    adapter.close()
    server.close()


def test_tcp_adapter_reports_an_unreachable_indicator():
    with pytest.raises(AdapterError, match="Cannot connect"):
        TcpAdapter({"host": "127.0.0.1", "port": 9}, b"\r\n", connect_timeout=0.5).open()


def test_manufacturer_api_refuses_to_start_without_an_implementation():
    with pytest.raises(AdapterError, match="not implemented"):
        ManufacturerApiAdapter({"url": "https://vendor.example"}).open()


def test_simulator_settles_on_the_target(tmp_path):
    control = tmp_path / "scale.json"
    control.write_text(json.dumps({"weight_kg": 24560}))
    sim = SimulatorAdapter(control, interval=0, settle_seconds=0, seed=1)
    sim.open()
    parser = FrameParser(SIMULATOR_SETTINGS)
    frames = [parser.parse(sim.read_frame(0)) for _ in range(20)]
    assert frames[0].device_stable is False
    assert frames[-1].weight_kg == Decimal("24560") and frames[-1].device_stable is True
    control.write_text(json.dumps({"fail": True}))
    with pytest.raises(AdapterError):
        sim.read_frame(0)


# --------------------------------------------------------------------------- offline queue
def test_queue_survives_restarts_and_removes_sent_items(tmp_path):
    path = tmp_path / "q.sqlite3"
    queue = OfflineQueue(path)
    for n in range(3):
        queue.push({"reading_id": str(n)})
    again = OfflineQueue(path)
    batch = again.peek(2)
    assert [item["reading_id"] for _, item in batch] == ["0", "1"]
    again.remove([row_id for row_id, _ in batch])
    assert len(again) == 1


# --------------------------------------------------------------------------- service
CONFIG = {
    "code": "WB-1",
    "connection_type": "SERIAL",
    "connection_settings": {"port": "COM3", "baudrate": 9600},
    "parser_settings": {
        "pattern": r"(?P<stable>ST|US),GS,(?P<weight>[+-]?\d+)kg",
        "unit": "KG",
        "divisor": 1,
        "stable_value": "ST",
        "terminator": "\\r\\n",
    },
    "stability_count": 2,
    "stability_tolerance_kg": "10",
    "resolution_kg": "10",
    "is_active": True,
}


class FakeApi:
    def __init__(self):
        self.readings, self.heartbeats, self.events = [], [], []
        self.down = False
        self.reject_readings = None

    def config(self):
        if self.down:
            raise ApiUnavailable("down")
        return CONFIG

    def send_readings(self, readings):
        if self.down:
            raise ApiUnavailable("down")
        if self.reject_readings:
            raise ApiRejected(self.reject_readings, "no")
        self.readings.extend(readings)

    def heartbeat(self, status, message=""):
        if self.down:
            raise ApiUnavailable("down")
        self.heartbeats.append(status)

    def send_events(self, events):
        if self.down:
            raise ApiUnavailable("down")
        self.events.extend(events)


class ScriptedAdapter:
    def __init__(self, frames, fail_open=0):
        self.frames = list(frames)
        self.fail_open = fail_open
        self.opened = 0

    def open(self):
        if self.fail_open:
            self.fail_open -= 1
            raise AdapterError("COM3 not found")
        self.opened += 1

    def read_frame(self, timeout):
        if not self.frames:
            return None
        frame = self.frames.pop(0)
        if isinstance(frame, Exception):
            raise frame
        return frame

    def close(self):
        pass

    def describe(self):
        return "scripted"


class Clock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t

    def sleep(self, seconds):
        self.t += seconds


def make_service(tmp_path, adapter, api=None):
    clock = Clock()
    api = api or FakeApi()
    service = AgentService(
        api, OfflineQueue(tmp_path / "q.sqlite3"), adapter_factory=lambda c, p: adapter, clock=clock, sleep=clock.sleep, heartbeat_every=5
    )
    return service, api, clock


def test_readings_flow_with_stability_and_change_detection(tmp_path):
    adapter = ScriptedAdapter(["US,GS,+12000kg", "ST,GS,+24560kg", "ST,GS,+24560kg", "ST,GS,+24560kg", "noise"])
    service, api, clock = make_service(tmp_path, adapter)
    for _ in range(5):
        service.step()
        clock.t += 0.2
    weights = [(r["weight_kg"], r["is_stable"]) for r in api.readings]
    # Unchanged readings within the keep-alive interval are not resent.
    assert weights == [("12000.000", False), ("24560.000", False), ("24560.000", True)]
    assert api.heartbeats[0] in ("CONNECTED",)
    assert {e["event"] for e in api.events} >= {"AGENT_STARTED", "CONNECTED"}


def test_reconnects_with_backoff_after_a_failure(tmp_path):
    adapter = ScriptedAdapter(["ST,GS,+100kg", AdapterError("cable pulled"), "ST,GS,+200kg"], fail_open=1)
    service, api, clock = make_service(tmp_path, adapter)
    service.step()  # open fails
    assert service.status == "RECONNECTING" and service.retry_at == 1  # first retry after 1 s
    clock.t += 2
    service.step()  # opens, reads 100
    assert service.status == "CONNECTED"
    service.step()  # read fails
    assert service.status == "RECONNECTING" and "cable pulled" in service.message
    clock.t += 2
    service.step()
    clock.t += 1
    service.step()
    assert [r["weight_kg"] for r in api.readings][-1] == "200.000"
    assert any(e["event"] == "DISCONNECTED" for e in api.events)


def test_readings_are_kept_while_the_server_is_down(tmp_path):
    adapter = ScriptedAdapter([f"US,GS,+{1000 * n}kg" for n in range(1, 6)])
    service, api, clock = make_service(tmp_path, adapter)
    service.step()
    api.down = True
    for _ in range(4):
        clock.t += 1
        service.step()
    assert len(service.queue) == 4 and len(api.readings) == 1
    api.down = False
    clock.t += 1
    service.step()
    assert len(service.queue) == 0
    assert [r["weight_kg"] for r in api.readings] == [f"{1000 * n}.000" for n in range(1, 6)]
    assert len({r["reading_id"] for r in api.readings}) == 5


def test_a_revoked_key_keeps_readings_for_later(tmp_path):
    service, api, clock = make_service(tmp_path, ScriptedAdapter(["ST,GS,+500kg"]))
    api.reject_readings = 401
    service.step()
    assert len(service.queue) == 1


def test_an_inactive_device_is_not_read(tmp_path):
    adapter = ScriptedAdapter(["ST,GS,+500kg"])
    api = FakeApi()
    service, _, _ = make_service(tmp_path, adapter, api)
    CONFIG["is_active"] = False
    try:
        service.step()
    finally:
        CONFIG["is_active"] = True
    assert adapter.opened == 0 and service.status == "ERROR"
