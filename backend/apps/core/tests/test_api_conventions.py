import json

import pytest

pytestmark = pytest.mark.django_db


def test_health_reports_database_and_cache(api):
    response = api.get("/api/v1/health/")
    assert response.status_code == 200
    body = response.json()
    assert body == {"success": True, "data": {"status": "ok", "database": "ok", "cache": "ok"}}


def test_every_response_carries_a_request_id(api):
    response = api.get("/api/v1/health/")
    assert len(response["X-Request-ID"]) >= 8


def test_valid_incoming_request_id_is_echoed(api):
    response = api.get("/api/v1/health/", HTTP_X_REQUEST_ID="abcdef12-3456")
    assert response["X-Request-ID"] == "abcdef12-3456"


def test_malformed_request_id_is_replaced(api):
    response = api.get("/api/v1/health/", HTTP_X_REQUEST_ID="bad id <script>")
    assert response["X-Request-ID"] != "bad id <script>"


def test_unknown_url_returns_json_error(api):
    response = api.get("/api/v1/does-not-exist/")
    assert response.status_code == 404
    body = response.json()
    assert body["success"] is False
    assert body["error"]["code"] == "not_found"


def test_validation_errors_use_the_error_envelope(api):
    response = api.post("/api/v1/auth/login/", {"portal": "staff"}, format="json")
    assert response.status_code == 400
    error = response.json()["error"]
    assert error["code"] == "validation_error"
    assert set(error["fields"]) == {"identifier", "password"}
    assert error["request_id"]


def test_unauthenticated_requests_get_401_envelope(api):
    response = api.get("/api/v1/auth/me/")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "not_authenticated"


def test_garbage_bearer_token_is_rejected(api):
    api.credentials(HTTP_AUTHORIZATION="Bearer not-a-jwt")
    response = api.get("/api/v1/auth/me/")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "token_not_valid"


def test_openapi_schema_is_generated(api):
    response = api.get("/api/v1/schema/", HTTP_ACCEPT="application/vnd.oai.openapi+json")
    assert response.status_code == 200
    schema = response.json()
    assert schema["info"]["title"] == "SugarCane Connect API"
    assert "/api/v1/auth/login/" in schema["paths"]
    assert "/api/v1/users/" in schema["paths"]


def test_swagger_ui_is_served(api):
    response = api.get("/api/v1/docs/")
    assert response.status_code == 200
    assert b"swagger" in response.content.lower()


def test_security_headers_present(api):
    response = api.get("/api/v1/health/")
    assert response["X-Content-Type-Options"] == "nosniff"
    assert response["X-Frame-Options"] == "DENY"


def test_cors_allows_only_configured_origin(api):
    ok = api.get("/api/v1/health/", HTTP_ORIGIN="http://localhost:5173")
    assert ok["Access-Control-Allow-Origin"] == "http://localhost:5173"
    assert ok["Access-Control-Allow-Credentials"] == "true"
    blocked = api.get("/api/v1/health/", HTTP_ORIGIN="https://evil.example")
    assert "Access-Control-Allow-Origin" not in blocked


def test_disallowed_host_returns_json_error(api, settings):
    settings.ALLOWED_HOSTS = ["localhost"]
    response = api.get("/api/v1/health/", HTTP_HOST="evil.example")
    assert response.status_code == 400
    assert response["Content-Type"].startswith("application/json")
    body = response.json()
    assert body["success"] is False
    assert body["error"]["code"] == "bad_request"
    assert body["error"]["request_id"]


def test_json_403_handler_uses_the_error_envelope(rf):
    from apps.core.views import json_403

    response = json_403(rf.get("/"))
    assert response.status_code == 403
    assert json.loads(response.content)["error"]["code"] == "permission_denied"
