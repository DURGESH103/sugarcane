import uuid
from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.procurement.services import deliveries as delivery_service
from apps.procurement.tests.conftest import (  # noqa: F401 (fixtures)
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
    make_vehicle,
    other_village,
    season,
    transporter,
    variety,
    vehicle,
    village,
)
from apps.weighbridge.services import devices as device_service


@pytest.fixture
def device(admin):
    return device_service.save_device(
        admin,
        {
            "code": "wb-1",
            "name": "Main weighbridge",
            "connection_type": "SIMULATOR",
            "capacity_kg": Decimal("60000"),
            "min_weight_kg": Decimal("200"),
            "resolution_kg": Decimal("10"),
        },
    )


@pytest.fixture
def device_key(admin, device):
    return device_service.issue_key(admin, device)


@pytest.fixture
def agent(device_key):
    client = APIClient(REMOTE_ADDR="10.0.0.9")
    client.credentials(HTTP_AUTHORIZATION=f"Device {device_key}")
    return client


@pytest.fixture
def send_reading(agent):
    """Send one reading as the agent would; returns its reading id."""

    def _send(weight, stable=True):
        reading_id = str(uuid.uuid4())
        response = agent.post(
            "/api/v1/weighbridge/agent/readings/",
            {
                "readings": [
                    {
                        "reading_id": reading_id,
                        "weight_kg": str(weight),
                        "is_stable": stable,
                        "raw_frame": f"ST,GS,{weight}kg",
                    }
                ]
            },
            format="json",
        )
        assert response.status_code == 200, response.content
        return reading_id

    return _send


@pytest.fixture
def make_arrived(admin, season, variety, make_vehicle, farmer):
    def _make(for_farmer=None):
        delivery, _ = delivery_service.create_delivery(
            admin,
            {"farmer": for_farmer or farmer, "variety": variety, "vehicle": make_vehicle(), "record_arrival": True},
        )
        return delivery

    return _make


@pytest.fixture
def arrived(make_arrived):
    return make_arrived()
