"""Indicators on the factory network (TCP/IP), or serial-to-Ethernet converters, that stream frames."""

import socket
from collections import deque

from .base import Adapter, AdapterError, LineBuffer


class TcpAdapter(Adapter):
    name = "tcp"

    def __init__(self, settings: dict, terminator: bytes, connect_timeout: float = 5):
        self.host = settings["host"]
        self.port = int(settings["port"])
        self.connect_timeout = connect_timeout
        self.buffer = LineBuffer(terminator)
        self.pending: deque[str] = deque()
        self.sock: socket.socket | None = None

    def describe(self) -> str:
        return f"tcp {self.host}:{self.port}"

    def open(self) -> None:
        try:
            self.sock = socket.create_connection((self.host, self.port), timeout=self.connect_timeout)
        except OSError as exc:
            raise AdapterError(f"Cannot connect to {self.host}:{self.port}: {exc}") from exc

    def read_frame(self, timeout: float) -> str | None:
        if self.pending:
            return self.pending.popleft()
        if self.sock is None:
            raise AdapterError("Not connected.")
        self.sock.settimeout(timeout)
        try:
            data = self.sock.recv(1024)
        except TimeoutError:
            return None
        except OSError as exc:
            raise AdapterError(f"Connection lost: {exc}") from exc
        if data == b"":
            raise AdapterError("The indicator closed the connection.")
        self.pending.extend(self.buffer.feed(data))
        return self.pending.popleft() if self.pending else None

    def close(self) -> None:
        if self.sock is not None:
            try:
                self.sock.close()
            finally:
                self.sock = None
