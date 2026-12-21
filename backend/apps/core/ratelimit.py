"""Small cache-backed rate limiter used for OTP and similar abuse-prone operations."""

from django.core.cache import cache


def hit(key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
    """Count one event for ``key``. Returns (allowed, current_count)."""
    cache_key = f"rl:{key}"
    added = cache.add(cache_key, 1, timeout=window_seconds)
    if added:
        return True, 1
    try:
        count = cache.incr(cache_key)
    except ValueError:  # expired between add() and incr()
        cache.add(cache_key, 1, timeout=window_seconds)
        count = 1
    return count <= limit, count


def is_cooling_down(key: str) -> int:
    """Return remaining seconds of a cooldown for ``key`` (0 if none)."""
    expires_at = cache.get(f"cd:{key}")
    if expires_at is None:
        return 0
    import time

    return max(0, int(expires_at - time.time()))


def start_cooldown(key: str, seconds: int) -> None:
    import time

    cache.set(f"cd:{key}", time.time() + seconds, timeout=seconds)
