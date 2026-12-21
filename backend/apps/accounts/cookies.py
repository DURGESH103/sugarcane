"""Refresh-token cookie and double-submit CSRF token handling."""

import secrets

from django.conf import settings
from django.utils.crypto import constant_time_compare

from apps.core.exceptions import ServiceError


def _cfg():
    return settings.AUTH_COOKIE


def set_auth_cookies(response, refresh_token: str, max_age: int) -> None:
    cfg = _cfg()
    response.set_cookie(
        cfg["REFRESH_NAME"],
        refresh_token,
        max_age=max_age,
        path=cfg["PATH"],
        domain=cfg["DOMAIN"],
        secure=cfg["SECURE"],
        httponly=True,
        samesite=cfg["SAMESITE"],
    )
    # Readable by the SPA so it can echo it in the X-CSRF-Token header.
    response.set_cookie(
        cfg["CSRF_NAME"],
        secrets.token_urlsafe(32),
        max_age=max_age,
        path="/",
        domain=cfg["DOMAIN"],
        secure=cfg["SECURE"],
        httponly=False,
        samesite=cfg["SAMESITE"],
    )


def clear_auth_cookies(response) -> None:
    cfg = _cfg()
    response.delete_cookie(cfg["REFRESH_NAME"], path=cfg["PATH"], domain=cfg["DOMAIN"], samesite=cfg["SAMESITE"])
    response.delete_cookie(cfg["CSRF_NAME"], path="/", domain=cfg["DOMAIN"], samesite=cfg["SAMESITE"])


def get_refresh_cookie(request) -> str | None:
    return request.COOKIES.get(_cfg()["REFRESH_NAME"])


def enforce_csrf(request) -> None:
    """Require the X-CSRF-Token header to match the sc_csrf cookie (double-submit)."""
    cookie = request.COOKIES.get(_cfg()["CSRF_NAME"], "")
    header = request.headers.get("X-CSRF-Token", "")
    if not cookie or not header or not constant_time_compare(cookie, header):
        raise ServiceError(
            "Security token missing or invalid. Please sign in again.", code="csrf_failed", status_code=403
        )
