"""RS232 serial and USB-to-serial indicators (both appear as a serial port to the PC).

Requires the ``pyserial`` package on the weighbridge PC. Port, baud rate, data bits, parity and stop
bits come from the device configuration (from the indicator's manual).
"""

from collections import deque

from .base import Adapter, AdapterError, LineBuffer


class SerialAdapter(Adapter):
    name = "serial"

    def __init__(self, settings: dict, terminator: bytes, serial_factory=None):
        self.settings = settings
        self.buffer = LineBuffer(terminator)
        self.pending: deque[str] = deque()
        self.port = None
        self._factory = serial_factory

    def describe(self) -> str:
        return f"serial {self.settings.get('port')} @ {self.settings.get('baudrate')}"

    def open(self) -> None:
        factory = self._factory
        if factory is None:
            try:
                import serial  # type: ignore[import-not-found]
            except ImportError as exc:
                raise AdapterError("pyserial is not installed on this PC: pip install pyserial") from exc
            factory = serial.Serial
        try:
            self.port = factory(
                port=self.settings["port"],
                baudrate=int(self.settings["baudrate"]),
                bytesize=int(self.settings.get("bytesize", 8)),
                parity=str(self.settings.get("parity", "N")),
                stopbits=float(self.settings.get("stopbits", 1)),
                timeout=0.2,
            )
        except Exception as exc:  # noqa: BLE001 - every driver error means "cannot open"
            raise AdapterError(f"Cannot open {self.settings.get('port')}: {exc}") from exc

    def read_frame(self, timeout: float) -> str | None:
        if self.pending:
            return self.pending.popleft()
        if self.port is None:
            raise AdapterError("The serial port is not open.")
        try:
            data = self.port.read(256)
        except Exception as exc:  # noqa: BLE001 - unplugged USB adapters raise various errors
            raise AdapterError(f"Serial read failed: {exc}") from exc
        self.pending.extend(self.buffer.feed(data or b""))
        return self.pending.popleft() if self.pending else None

    def close(self) -> None:
        if self.port is not None:
            try:
                self.port.close()
            finally:
                self.port = None
