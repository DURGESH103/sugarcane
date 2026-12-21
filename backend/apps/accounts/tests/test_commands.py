import pytest
from django.core.management import CommandError, call_command

from apps.accounts.constants import RoleCode
from apps.accounts.models import User
from conftest import PASSWORD

pytestmark = pytest.mark.django_db


class TestCreateSuperadmin:
    def test_creates_super_admin_from_env_password(self, monkeypatch):
        monkeypatch.setenv("SUPERADMIN_PASSWORD", PASSWORD)
        call_command("create_superadmin", username="owner", full_name="Factory Owner", email="owner@example.com")
        user = User.objects.get(username="owner")
        assert user.role.code == RoleCode.SUPER_ADMIN
        assert user.check_password(PASSWORD)
        assert user.password_changed_at is not None
        assert user.must_change_password is False

    def test_rejects_weak_password(self, monkeypatch):
        monkeypatch.setenv("SUPERADMIN_PASSWORD", "password")
        with pytest.raises(CommandError):
            call_command("create_superadmin", username="owner", full_name="Factory Owner", email="owner@example.com")
        assert not User.objects.filter(username="owner").exists()

    def test_requires_a_recovery_channel(self, monkeypatch):
        monkeypatch.setenv("SUPERADMIN_PASSWORD", PASSWORD)
        with pytest.raises(CommandError, match="--email or --mobile"):
            call_command("create_superadmin", username="owner", full_name="Factory Owner")

    def test_rejects_invalid_mobile(self, monkeypatch):
        monkeypatch.setenv("SUPERADMIN_PASSWORD", PASSWORD)
        with pytest.raises(CommandError):
            call_command("create_superadmin", username="owner", full_name="Factory Owner", mobile="12345")

    def test_rejects_duplicate_username(self, monkeypatch, make_user):
        make_user(username="owner")
        monkeypatch.setenv("SUPERADMIN_PASSWORD", PASSWORD)
        with pytest.raises(CommandError, match="already exists"):
            call_command("create_superadmin", username="owner", full_name="Factory Owner", email="o@example.com")


class TestSeedDemoUsers:
    def test_seeds_one_user_per_role_and_is_idempotent(self, monkeypatch, settings):
        settings.DEBUG = True
        monkeypatch.setenv("DEMO_PASSWORD", PASSWORD)
        call_command("seed_demo_users")
        call_command("seed_demo_users")
        users = User.objects.filter(email__endswith="@sugarcane.local") | User.objects.filter(username="9800000007")
        assert users.count() == 7
        assert set(users.values_list("role__code", flat=True)) == set(RoleCode.values)
        assert all(u.password_changed_at is not None and u.check_password(PASSWORD) for u in users)

    def test_refuses_without_debug(self, monkeypatch, settings):
        settings.DEBUG = False
        monkeypatch.delenv("ALLOW_DEMO_SEED", raising=False)
        monkeypatch.setenv("DEMO_PASSWORD", PASSWORD)
        with pytest.raises(CommandError, match="DEBUG"):
            call_command("seed_demo_users")

    def test_requires_password_env(self, monkeypatch, settings):
        settings.DEBUG = True
        monkeypatch.delenv("DEMO_PASSWORD", raising=False)
        with pytest.raises(CommandError, match="DEMO_PASSWORD"):
            call_command("seed_demo_users")
