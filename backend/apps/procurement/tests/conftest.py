import pytest

from apps.land.tests.conftest import (  # noqa: F401 (fixtures)
    acre,
    admin,
    crop,
    farmer,
    hectare,
    land,
    make_crop,
    make_farmer,
    make_land,
    make_season,
    other_village,
    season,
    variety,
    village,
)
from apps.procurement.services import fleet

_regs = iter(range(1000, 9999))


@pytest.fixture
def transporter(admin):
    return fleet.save_transporter(admin, {"name": "Shiv Transport", "mobile": "9812345670"})


@pytest.fixture
def make_vehicle(admin):
    def _make(*, number=None, vehicle_type="TRACTOR_TROLLEY", transporter=None):
        return fleet.save_vehicle(
            admin,
            {
                "registration_number": number or f"BR22AB{next(_regs)}",
                "vehicle_type": vehicle_type,
                "transporter": transporter,
            },
        )

    return _make


@pytest.fixture
def vehicle(make_vehicle, transporter):
    return make_vehicle(transporter=transporter)
