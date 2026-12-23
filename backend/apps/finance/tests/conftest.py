import datetime as dt
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.finance.services import rates as rate_service
from apps.weighbridge.services import weighments as wb
from apps.weighbridge.tests.conftest import (  # noqa: F401 (fixtures)
    acre,
    admin,
    agent,
    arrived,
    crop,
    device,
    device_key,
    farmer,
    hectare,
    land,
    make_arrived,
    make_crop,
    make_farmer,
    make_land,
    make_season,
    make_vehicle,
    other_village,
    season,
    send_reading,
    transporter,
    variety,
    vehicle,
    village,
)


@pytest.fixture
def approver(make_user):
    return make_user("ACCOUNTS_MANAGER")


@pytest.fixture
def manager(make_user):
    return make_user("FACTORY_MANAGER")


@pytest.fixture
def accountant(make_user):
    return make_user("ACCOUNTANT")


@pytest.fixture
def make_rate(approver, manager, season):
    """An approved rate: drafted by the accounts manager, approved by the factory manager."""

    def _make(per_tonne="3400.00", *, variety=None, effective_from=None, rate_season=None):
        rate = rate_service.save_draft(
            approver,
            {
                "season": rate_season or season,
                "variety": variety,
                "rate_per_tonne": Decimal(per_tonne),
                "effective_from": effective_from or (timezone.localdate() - dt.timedelta(days=30)),
                "policy_reference": "Board resolution 12/2026",
            },
        )
        rate_service.submit(approver, rate)
        return rate_service.approve(manager, rate)

    return _make


@pytest.fixture
def make_accepted(admin, make_arrived, device):
    """A delivery weighed and accepted with the given net weight (manual weighment by the admin)."""

    def _make(net_kg="16440", *, gross_kg="24560", for_farmer=None):
        delivery = make_arrived(for_farmer)
        notes = "Recorded for the finance tests"
        weighment = wb.capture_gross(
            admin, delivery, {"source": "MANUAL", "device": device, "weight_kg": Decimal(gross_kg), "notes": notes}
        )
        tare = Decimal(gross_kg) - Decimal(net_kg)
        weighment = wb.capture_tare(
            admin, weighment, {"source": "MANUAL", "device": device, "weight_kg": tare, "notes": notes}
        )
        wb.confirm(admin, weighment)
        delivery.refresh_from_db()
        return delivery

    return _make


@pytest.fixture
def verified_farmer(farmer):
    """The approved demo farmer, whose bank details were verified at approval."""
    assert farmer.bank_account.is_verified
    return farmer
