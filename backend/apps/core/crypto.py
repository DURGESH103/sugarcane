"""Field-level protection for sensitive values (e.g. bank account numbers).

* ``encrypt`` / ``decrypt``: reversible, with Fernet (AES-128-CBC + HMAC). ``FIELD_ENCRYPTION_KEYS``
  holds one or more keys, newest first, so keys can be rotated: new data uses the first key and
  older data stays readable while any listed key can decrypt it.
* ``fingerprint``: a keyed one-way hash (HMAC-SHA256 with ``FIELD_HASH_KEY``) used to find
  duplicates without decrypting anything.
"""

import hashlib
import hmac
from functools import cache

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured


class DecryptionError(Exception):
    pass


@cache
def _fernet(keys: tuple[str, ...]) -> MultiFernet:
    if not keys:
        raise ImproperlyConfigured("FIELD_ENCRYPTION_KEYS is not set; sensitive fields cannot be stored.")
    try:
        return MultiFernet([Fernet(key.strip().encode()) for key in keys])
    except ValueError as exc:
        raise ImproperlyConfigured("FIELD_ENCRYPTION_KEYS contains an invalid Fernet key.") from exc


def _cipher() -> MultiFernet:
    return _fernet(tuple(settings.FIELD_ENCRYPTION_KEYS))


def encrypt(value: str) -> str:
    return _cipher().encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _cipher().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise DecryptionError("Stored value cannot be decrypted with the configured keys.") from exc


def fingerprint(value: str, *, namespace: str) -> str:
    key = settings.FIELD_HASH_KEY
    if not key:
        raise ImproperlyConfigured("FIELD_HASH_KEY is not set; sensitive fields cannot be fingerprinted.")
    return hmac.new(key.encode(), f"{namespace}:{value}".encode(), hashlib.sha256).hexdigest()


def is_configured() -> bool:
    return bool(settings.FIELD_ENCRYPTION_KEYS and settings.FIELD_HASH_KEY)
