import itertools

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.accounts.models import Role, User
from apps.notifications.sms import LocMemSMSBackend

PASSWORD = "Sugar#2026cane"
_seq = itertools.count(1)


@pytest.fixture(autouse=True)
def _isolation():
    cache.clear()
    LocMemSMSBackend.outbox.clear()
    LocMemSMSBackend.fail_with = None
    yield
    cache.clear()


@pytest.fixture
def sms_outbox():
    return LocMemSMSBackend.outbox


@pytest.fixture
def make_user(db):
    def _make(role="REGISTRATION_OFFICER", *, username=None, password=PASSWORD, email=None, mobile=None, **extra):
        n = next(_seq)
        role_obj = Role.objects.get(code=role)
        if role == "FARMER":
            mobile = mobile or f"97{n:08d}"
            username = mobile
        else:
            username = username or f"user{n}"
            if email is None and mobile is None:
                email = f"{username}@example.com"
        user = User(
            username=username,
            full_name=extra.pop("full_name", f"Test User {n}"),
            email=email,
            mobile=mobile,
            role=role_obj,
            **extra,
        )
        user.set_password(password)
        user.save()
        return user

    return _make


@pytest.fixture
def api():
    return APIClient(REMOTE_ADDR="10.0.0.1")


def login(client: APIClient, user: User, portal: str | None = None, password: str = PASSWORD):
    """Sign in through the real endpoint and attach the access token."""
    if portal is None:
        portal = {"ADMIN": "admin", "STAFF": "staff", "FARMER": "farmer"}[user.role.portal]
    identifier = user.mobile if portal == "farmer" else user.username
    response = client.post(
        "/api/v1/auth/login/", {"portal": portal, "identifier": identifier, "password": password}, format="json"
    )
    assert response.status_code == 200, response.content
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['data']['access']}")
    return response


def csrf_headers(client: APIClient) -> dict:
    return {"HTTP_X_CSRF_TOKEN": client.cookies["sc_csrf"].value}


@pytest.fixture
def auth_client(make_user):
    """Return a factory: auth_client(role) -> (client, user), signed in via the API."""

    def _auth(role="SUPER_ADMIN", **kwargs):
        user = make_user(role, **kwargs)
        client = APIClient(REMOTE_ADDR="10.0.0.2")
        login(client, user)
        return client, user

    return _auth
