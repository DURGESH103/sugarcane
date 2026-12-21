import pytest
from django.core.management import CommandError, call_command

from apps.farmers.models import Farmer, FarmerStatus

pytestmark = pytest.mark.django_db


def test_demo_seed_links_the_demo_farmer_and_is_repeatable(monkeypatch, settings):
    settings.DEBUG = True
    monkeypatch.setenv("DEMO_PASSWORD", "Sugar#2026cane")
    call_command("seed_demo_users")
    call_command("seed_demo_farmers")
    call_command("seed_demo_farmers")
    demo = Farmer.objects.get(mobile="9800000007")
    assert demo.status == FarmerStatus.APPROVED and demo.farmer_code.startswith("SCF-")
    assert demo.user.username == "9800000007" and demo.bank_account.is_verified
    assert Farmer.objects.filter(status=FarmerStatus.PENDING).count() == 2
    assert Farmer.objects.count() == 3


def test_demo_seed_refuses_without_debug(settings, monkeypatch):
    settings.DEBUG = False
    monkeypatch.delenv("ALLOW_DEMO_SEED", raising=False)
    with pytest.raises(CommandError):
        call_command("seed_demo_farmers")
