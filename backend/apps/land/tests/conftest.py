"""Fixtures for land, crop and procurement tests. Everything is created through the service layer."""

import datetime as dt
import itertools
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.farmers.tests.conftest import make_farmer, other_village, village  # noqa: F401 (fixtures)
from apps.land.models import AreaUnit
from apps.land.services import crops as crop_service
from apps.land.services import land as land_service
from apps.land.services import masters
from apps.seasons import services as season_service

_codes = itertools.count(1)


@pytest.fixture
def admin(make_user):
    return make_user("SUPER_ADMIN")


@pytest.fixture
def make_season(admin):
    def _make(*, start=None, end=None, open_now=False, name=None, code=None):
        n = next(_codes)
        today = timezone.localdate()
        start = start or today - dt.timedelta(days=60)
        end = end or start + dt.timedelta(days=200)
        season = season_service.save_season(
            admin,
            {"name": name or f"Season {n}", "code": code or f"S{n:03d}", "start_date": start, "end_date": end},
        )
        return season_service.open_season(admin, season) if open_now else season

    return _make


@pytest.fixture
def season(make_season):
    """The active season, started 60 days ago."""
    return make_season(open_now=True, name="2026-27", code="2627")


@pytest.fixture
def variety(admin):
    return masters.save_variety(admin, {"code": "Co 0238", "name": "Karan 4"})


@pytest.fixture
def hectare(db):
    return AreaUnit.objects.get(code="HECTARE")


@pytest.fixture
def acre(db):
    return AreaUnit.objects.get(code="ACRE")


@pytest.fixture
def farmer(make_farmer):
    """An approved farmer."""
    return make_farmer(approve_now=True)


@pytest.fixture
def make_land(admin, village, hectare):  # noqa: F811
    def _make(farmer, *, survey="101/2", area="2.5", unit=None, **extra):
        data = {"village": village, "survey_number": survey, "area": Decimal(area), "area_unit": unit or hectare}
        data.update(extra)
        return land_service.create_land(admin, farmer, data)

    return _make


@pytest.fixture
def land(farmer, make_land):
    return make_land(farmer)


@pytest.fixture
def make_crop(admin, season, variety):
    def _make(land, *, area="1.5", crop_season=None, planted_days_ago=200, **extra):
        today = timezone.localdate()
        data = {
            "season": crop_season or season,
            "variety": variety,
            "planting_date": today - dt.timedelta(days=planted_days_ago),
            "planted_area": Decimal(area),
            "expected_harvest_date": today + dt.timedelta(days=30),
        }
        data.update(extra)
        return crop_service.register_crop(admin, land, data)

    return _make


@pytest.fixture
def crop(land, make_crop):
    return make_crop(land)
