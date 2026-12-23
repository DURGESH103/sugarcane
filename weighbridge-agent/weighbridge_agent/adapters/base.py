"""Common interface for every way of talking to a weight indicator."""

from abc import ABC, abstractmethod


class AdapterError(Exception):
    """The connection failed or dropped; the agent will reconnect with back-off."""


class Adapter(ABC):
    """Opens a connection, returns one text frame at a time, and closes cleanly."""

    name = "adapter"

    @abstractmethod
    def open(self) -> None: ...

    @abstractmethod
    def read_frame(self, timeout: float) -> str | None:
        """One complete frame, or None if nothing arrived within ``timeout`` seconds."""

    @abstractmethod
    def close(self) -> None: ...

    def describe(self) -> str:
        return self.name


class LineBuffer:
    """Splits a byte stream into frames on the configured terminator."""

    def __init__(self, terminator: bytes, max_len: int = 512):
        self.terminator = terminator
        self.max_len = max_len
        self.buffer = b""

    def feed(self, data: bytes) -> list[str]:
        self.buffer += data
        frames = []
        while self.terminator in self.buffer:
            raw, self.buffer = self.buffer.split(self.terminator, 1)
            text = raw.decode("ascii", errors="replace").strip("\x02\x03 \r\n")  # STX/ETX framing bytes
            if text:
                frames.append(text)
        if len(self.buffer) > self.max_len:  # garbage without terminators: drop it
            self.buffer = b""
        return frames
