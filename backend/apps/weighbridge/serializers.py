from decimal import Decimal

from rest_framework import serializers

from apps.land.serializers import FarmerRefSerializer
from apps.procurement.models import CaneDelivery
from apps.seasons.serializers import SeasonSummarySerializer

from .models import (
    ConnectionType,
    CorrectionField,
    DeviceCalibration,
    DeviceLog,
    WeighbridgeDevice,
    Weighment,
    WeighmentEvent,
    WeightCorrection,
    WeightSource,
)
from .services.devices import calibration_state, connection_state

WEIGHT = {"max_digits": 12, "decimal_places": 3}


# --------------------------------------------------------------------------- devices
class DeviceSerializer(serializers.ModelSerializer):
    connection_type_label = serializers.CharField(source="get_connection_type_display", read_only=True)
    connection = serializers.SerializerMethodField()
    calibration = serializers.SerializerMethodField()
    has_key = serializers.SerializerMethodField()

    class Meta:
        model = WeighbridgeDevice
        fields = [
            "id",
            "code",
            "name",
            "location",
            "connection_type",
            "connection_type_label",
            "connection_settings",
            "parser_settings",
            "capacity_kg",
            "min_weight_kg",
            "resolution_kg",
            "stability_count",
            "stability_tolerance_kg",
            "max_reading_age_seconds",
            "is_active",
            "has_key",
            "api_key_prefix",
            "api_key_issued_at",
            "last_seen_at",
            "agent_status",
            "agent_message",
            "agent_version",
            "connection",
            "calibration",
            "created_at",
            "updated_at",
        ]

    def get_connection(self, device) -> str:
        return connection_state(device)

    def get_calibration(self, device) -> dict:
        return calibration_state(device)

    def get_has_key(self, device) -> bool:
        return bool(device.api_key_hash)


class DeviceRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = WeighbridgeDevice
        fields = ["id", "code", "name"]


class DeviceWriteSerializer(serializers.Serializer):
    code = serializers.RegexField(
        r"^[A-Za-z0-9-]{2,20}$", error_messages={"invalid": "Use 2 to 20 letters, digits or dashes, e.g. WB-1."}
    )
    name = serializers.CharField(max_length=120)
    location = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    connection_type = serializers.ChoiceField(choices=ConnectionType.choices)
    connection_settings = serializers.DictField(required=False, default=dict)
    parser_settings = serializers.DictField(required=False, default=dict)
    capacity_kg = serializers.DecimalField(**WEIGHT, min_value=Decimal("1"))
    min_weight_kg = serializers.DecimalField(**WEIGHT, min_value=Decimal("0"), required=False, default=Decimal("0"))
    resolution_kg = serializers.DecimalField(
        **WEIGHT, min_value=Decimal("0.001"), required=False, default=Decimal("10")
    )
    stability_count = serializers.IntegerField(min_value=1, max_value=20, required=False, default=3)
    stability_tolerance_kg = serializers.DecimalField(
        **WEIGHT, min_value=Decimal("0"), required=False, default=Decimal("10")
    )
    max_reading_age_seconds = serializers.IntegerField(min_value=2, max_value=120, required=False, default=10)
    is_active = serializers.BooleanField(required=False, default=True)


class CalibrationSerializer(serializers.ModelSerializer):
    recorded_by_name = serializers.CharField(source="recorded_by.full_name", read_only=True)

    class Meta:
        model = DeviceCalibration
        fields = [
            "id",
            "calibrated_on",
            "valid_until",
            "certificate_number",
            "agency",
            "remarks",
            "recorded_by_name",
            "created_at",
        ]
        read_only_fields = ["id", "recorded_by_name", "created_at"]


class DeviceLogSerializer(serializers.ModelSerializer):
    event_label = serializers.CharField(source="get_event_display")

    class Meta:
        model = DeviceLog
        fields = ["id", "event", "event_label", "message", "details", "occurred_at", "created_at"]


# --------------------------------------------------------------------------- agent
class AgentReadingSerializer(serializers.Serializer):
    reading_id = serializers.UUIDField()
    weight_kg = serializers.DecimalField(max_digits=14, decimal_places=3)
    is_stable = serializers.BooleanField(default=False)
    device_timestamp = serializers.DateTimeField(required=False, allow_null=True, default=None)
    raw_frame = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class AgentReadingBatchSerializer(serializers.Serializer):
    readings = AgentReadingSerializer(many=True, allow_empty=False, max_length=200)


class AgentHeartbeatSerializer(serializers.Serializer):
    status = serializers.CharField(max_length=14)
    message = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")
    version = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")


class AgentEventSerializer(serializers.Serializer):
    event = serializers.CharField(max_length=20)
    message = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    details = serializers.DictField(required=False, default=dict)
    occurred_at = serializers.DateTimeField(required=False, allow_null=True, default=None)


class AgentEventBatchSerializer(serializers.Serializer):
    events = AgentEventSerializer(many=True, max_length=50)


# --------------------------------------------------------------------------- weighments
class CaptureSerializer(serializers.Serializer):
    source = serializers.ChoiceField(choices=WeightSource.choices)
    device = serializers.PrimaryKeyRelatedField(queryset=WeighbridgeDevice.objects.all())
    reading = serializers.UUIDField(required=False, allow_null=True, default=None)
    weight_kg = serializers.DecimalField(**WEIGHT, required=False, allow_null=True, default=None)
    notes = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if attrs["source"] == WeightSource.MANUAL and attrs.get("weight_kg") is None:
            raise serializers.ValidationError({"weight_kg": ["Enter the weight in kilograms."]})
        return attrs


class StartWeighmentSerializer(CaptureSerializer):
    delivery = serializers.PrimaryKeyRelatedField(queryset=CaneDelivery.objects.all())


class _DeliveryRefSerializer(serializers.ModelSerializer):
    variety_code = serializers.CharField(source="variety.code")
    status_label = serializers.CharField(source="get_status_display")

    class Meta:
        model = CaneDelivery
        fields = [
            "id",
            "delivery_number",
            "slip_number",
            "status",
            "status_label",
            "variety_code",
            "arrived_at",
            "accepted_weight_kg",
        ]


def _operator(user) -> str:
    return user.full_name if user else ""


class WeighmentListSerializer(serializers.ModelSerializer):
    delivery = _DeliveryRefSerializer()
    farmer = FarmerRefSerializer()
    season = SeasonSummarySerializer()
    status_label = serializers.CharField(source="get_status_display")
    gross_device = DeviceRefSerializer(allow_null=True)
    tare_device = DeviceRefSerializer(allow_null=True)
    gross_operator_name = serializers.CharField(source="gross_operator.full_name", default="")
    tare_operator_name = serializers.CharField(source="tare_operator.full_name", default="")
    is_corrected = serializers.SerializerMethodField()
    has_manual = serializers.SerializerMethodField()

    class Meta:
        model = Weighment
        fields = [
            "id",
            "slip_number",
            "delivery",
            "farmer",
            "season",
            "vehicle_number",
            "status",
            "status_label",
            "gross_kg",
            "gross_at",
            "gross_source",
            "gross_device",
            "gross_operator_name",
            "tare_kg",
            "tare_at",
            "tare_source",
            "tare_device",
            "tare_operator_name",
            "effective_gross_kg",
            "effective_tare_kg",
            "net_kg",
            "confirmed_at",
            "is_corrected",
            "has_manual",
            "created_at",
        ]

    def get_is_corrected(self, w) -> bool:
        return w.effective_gross_kg != w.gross_kg or (w.tare_kg is not None and w.effective_tare_kg != w.tare_kg)

    def get_has_manual(self, w) -> bool:
        return WeightSource.MANUAL in (w.gross_source, w.tare_source)


class WeighmentEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = WeighmentEvent
        fields = ["id", "event", "label", "actor_label", "remarks", "details", "created_at"]


class CorrectionSerializer(serializers.ModelSerializer):
    field_label = serializers.CharField(source="get_field_display")
    status_label = serializers.CharField(source="get_status_display")
    requested_by_name = serializers.CharField(source="requested_by.full_name")
    decided_by_name = serializers.CharField(source="decided_by.full_name", default="")
    weighment_slip = serializers.CharField(source="weighment.slip_number")
    weighment_id = serializers.IntegerField(source="weighment.id")
    delivery_number = serializers.CharField(source="weighment.delivery.delivery_number")
    farmer_name = serializers.CharField(source="weighment.farmer.full_name")
    vehicle_number = serializers.CharField(source="weighment.vehicle_number")
    requested_by_id = serializers.IntegerField(source="requested_by.id")

    class Meta:
        model = WeightCorrection
        fields = [
            "id",
            "weighment_id",
            "weighment_slip",
            "delivery_number",
            "farmer_name",
            "vehicle_number",
            "field",
            "field_label",
            "current_kg",
            "corrected_kg",
            "reason",
            "status",
            "status_label",
            "requested_by_id",
            "requested_by_name",
            "requested_at",
            "decided_by_name",
            "decided_at",
            "decision_remarks",
        ]


class WeighmentDetailSerializer(WeighmentListSerializer):
    gross_notes = serializers.CharField()
    tare_notes = serializers.CharField()
    gross_reading = serializers.SerializerMethodField()
    tare_reading = serializers.SerializerMethodField()
    confirmed_by_name = serializers.CharField(source="confirmed_by.full_name", default="")
    voided_by_name = serializers.CharField(source="voided_by.full_name", default="")
    events = WeighmentEventSerializer(many=True)
    corrections = CorrectionSerializer(many=True)

    class Meta(WeighmentListSerializer.Meta):
        fields = [
            *WeighmentListSerializer.Meta.fields,
            "gross_notes",
            "tare_notes",
            "gross_reading",
            "tare_reading",
            "confirmed_by_name",
            "voided_by_name",
            "voided_at",
            "void_reason",
            "slip_print_count",
            "events",
            "corrections",
        ]

    def _reading(self, reading) -> dict | None:
        if reading is None:
            return None
        return {
            "reading_id": str(reading.reading_id),
            "weight_kg": str(reading.weight_kg),
            "device_timestamp": reading.device_timestamp,
            "received_at": reading.received_at,
            "raw_frame": reading.raw_frame,
        }

    def get_gross_reading(self, w) -> dict | None:
        return self._reading(w.gross_reading)

    def get_tare_reading(self, w) -> dict | None:
        return self._reading(w.tare_reading)


class WeighmentReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)


class WeighmentRemarksSerializer(serializers.Serializer):
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class CorrectionRequestSerializer(serializers.Serializer):
    field = serializers.ChoiceField(choices=CorrectionField.choices)
    corrected_kg = serializers.DecimalField(**WEIGHT, min_value=Decimal("0.001"))
    reason = serializers.CharField(max_length=500)


class SlipSerializer(serializers.Serializer):
    factory_name = serializers.CharField()
    copy_number = serializers.IntegerField()
    printed_at = serializers.DateTimeField()
    printed_by = serializers.CharField()
    weighment = WeighmentDetailSerializer()
