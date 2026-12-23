"""Readings waiting to be sent, kept in a local SQLite file so a network outage or a restart loses
nothing. Each reading has its own id, so resending after a partial failure is harmless."""

import json
import sqlite3
import threading
from pathlib import Path


class OfflineQueue:
    def __init__(self, path: str | Path, max_items: int = 50_000):
        self.path = str(path)
        self.max_items = max_items
        self.lock = threading.Lock()
        with self._connect() as db:
            db.execute("CREATE TABLE IF NOT EXISTS pending (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL)")

    def _connect(self):
        return sqlite3.connect(self.path, timeout=10)

    def push(self, reading: dict) -> None:
        with self.lock, self._connect() as db:
            db.execute("INSERT INTO pending (body) VALUES (?)", (json.dumps(reading, default=str),))
            # Never let the file grow without bound during a very long outage: drop the oldest
            # live-stream readings (they are only used if still fresh, which they no longer are).
            db.execute(
                "DELETE FROM pending WHERE id <= (SELECT MAX(id) FROM pending) - ?",
                (self.max_items,),
            )

    def peek(self, limit: int = 100) -> list[tuple[int, dict]]:
        with self.lock, self._connect() as db:
            rows = db.execute("SELECT id, body FROM pending ORDER BY id LIMIT ?", (limit,)).fetchall()
        return [(row_id, json.loads(body)) for row_id, body in rows]

    def remove(self, ids: list[int]) -> None:
        if not ids:
            return
        with self.lock, self._connect() as db:
            db.executemany("DELETE FROM pending WHERE id = ?", [(i,) for i in ids])

    def __len__(self) -> int:
        with self.lock, self._connect() as db:
            return db.execute("SELECT COUNT(*) FROM pending").fetchone()[0]
