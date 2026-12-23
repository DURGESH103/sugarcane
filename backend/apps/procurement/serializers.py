from rest_framework import serializers

from apps.farmers.models import Farmer
from apps.farmers.serializers import MobileField
from apps.land.models import CaneVariety, CropRegistration
from apps.land.serializers import FarmerRefSerializer, VarietyRefSerializer
from apps.seasons.models import Season
from apps.seasons.serializers import SeasonSummarySerializer

from .models import CaneDelivery, DeliveryEvent, Transporter, Vehicle, VehicleType


class _OptionalMobileField(MobileField):
    def to_internal_value(self, data):
        if data in ("", None):
            return ""
        return super().to_internal_value(data)


# --------------------------------------------------------------------------- fleet
class TransporterRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Transporter
        fields = ["id", "name", "mobile"]


class TransporterSerializer(serializers.ModelSerializer):
    vehicle_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Transporter
        fields = [
            "id",
            "name",
            "mobile",
            "address",
            "remarks",
            "is_active",
            "vehicle_count",
            "created_at",
            "updated_at",
        ]


class TransporterWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    mobile = _OptionalMobileField(max_length=14, required=False, allow_blank=True, default="")
    address = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    is_active = serializers.BooleanField(required=False, default=True)

    def validate_name(self, value):
        value = " ".join(value.split())
        if len(value) < 2:
            raise serializers.ValidationError("Enter the transporter's name.")
        return value


class VehicleSerializer(serializers.ModelSerializer):
    vehicle_type_label = serializers.CharField(source="get_vehicle_type_display", read_only=True)
    transporter = TransporterRefSerializer(allow_null=True)
    open_delivery_number = serializers.CharField(read_only=True, default=None, allow_null=True)

    class Meta:
        model = Vehicle
        fields = [
            "id",
            "registration_number",
            "vehicle_type",
            "vehicle_type_label",
            "transporter",
            "owner_name",
            "remarks",
            "is_active",
            "open_delivery_number",
            "created_at",
            "updated_at",
        ]


class VehicleWriteSerializer(serializers.Serializer):
    registration_number = serializers.CharField(max_length=30)
    vehicle_type = serializers.ChoiceField(choices=VehicleType.choices)
    transporter = serializers.PrimaryKeyRelatedField(
        queryset=Transporter.objects.all(), required=False, allow_null=True, default=None
    )
    owner_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    is_active = serializers.BooleanField(required=False, default=True)


class _VehicleRefSerializer(serializers.ModelSerializer):
    vehicle_type_label = serializers.CharField(source="get_vehicle_type_display")

    class Meta:
        model = Vehicle
        fields = ["id", "registration_number", "vehicle_type", "vehicle_type_label"]


# --------------------------------------------------------------------------- deliveries
class _CropRefSerializer(serializers.ModelSerializer):
    survey_number = serializers.CharField(source="land.survey_number")
    village_name = serializers.CharField(source="land.village.name")

    class Meta:
        model = CropRegistration
        fields = ["id", "registration_number", "survey_number", "village_name", "status"]


class DeliveryListSerializer(serializers.ModelSerializer):
    season = SeasonSummarySerializer()
    farmer = FarmerRefSerializer()
    variety = VarietyRefSerializer()
    vehicle = _VehicleRefSerializer(allow_null=True)
    transporter = TransporterRefSerializer(allow_null=True)
    status_label = serializers.CharField(source="get_status_display")
    weighment_status_label = serializers.CharField(source="get_weighment_status_display")

    class Meta:
        model = CaneDelivery
        fields = [
            "id",
            "delivery_number",
            "season",
            "farmer",
            "variety",
            "vehicle",
            "transporter",
            "slip_number",
            "delivery_date",
            "arrived_at",
            "status",
            "status_label",
            "weighment_status",
            "weighment_status_label",
            "accepted_weight_kg",
            "created_at",
        ]


class DeliveryEventSerializer(serializers.ModelSerializer):
    event_label = serializers.CharField(source="get_event_display")

    class Meta:
        model = DeliveryEvent
        fields = [
            "id",
            "event",
            "event_label",
            "from_status",
            "to_status",
            "actor_label",
            "remarks",
            "details",
            "created_at",
        ]


class DeliveryDetailSerializer(DeliveryListSerializer):
    crop = _CropRefSerializer(allow_null=True)
    events = DeliveryEventSerializer(many=True)
    created_by_name = serializers.CharField(source="created_by.full_name", default="")
    arrival_recorded_by_name = serializers.CharField(source="arrival_recorded_by.full_name", default="")

    class Meta(DeliveryListSerializer.Meta):
        fields = [
            *DeliveryListSerializer.Meta.fields,
            "crop",
            "driver_name",
            "driver_mobile",
            "status_reason",
            "remarks",
            "accepted_at",
            "receipt_print_count",
            "created_by_name",
            "arrival_recorded_by_name",
            "updated_at",
            "events",
        ]


class DeliveryCreateSerializer(serializers.Serializer):
    farmer = serializers.PrimaryKeyRelatedField(queryset=Farmer.objects.all())
    season = serializers.PrimaryKeyRelatedField(queryset=Season.objects.all(), required=False, allow_null=True)
    crop = serializers.PrimaryKeyRelatedField(
        queryset=CropRegistration.objects.all(), required=False, allow_null=True, default=None
    )
    variety = serializers.PrimaryKeyRelatedField(
        queryset=CaneVariety.objects.all(), required=False, allow_null=True, default=None
    )
    vehicle = serializers.PrimaryKeyRelatedField(
        queryset=Vehicle.objects.all(), required=False, allow_null=True, default=None
    )
    transporter = serializers.PrimaryKeyRelatedField(
        queryset=Transporter.objects.all(), required=False, allow_null=True, default=None
    )
    driver_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    driver_mobile = _OptionalMobileField(max_length=14, required=False, allow_blank=True, default="")
    slip_number = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    delivery_date = serializers.DateField(required=False, allow_null=True, default=None)
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    record_arrival = serializers.BooleanField(
        required=False, default=False, help_text="Also record that the vehicle has arrived (needs a vehicle)."
    )
    arrived_at = serializers.DateTimeField(required=False, allow_null=True, default=None)
    client_request_id = serializers.UUIDField(
        required=False,
        allow_null=True,
        default=None,
        help_text="A new UUID per form submission; resubmitting it returns the delivery already created.",
    )

    def validate(self, attrs):
        if attrs.get("record_arrival") and not attrs.get("vehicle"):
            raise serializers.ValidationError({"vehicle": ["Choose the vehicle to record its arrival."]})
        return attrs


class DeliveryUpdateSerializer(serializers.Serializer):
    crop = serializers.PrimaryKeyRelatedField(queryset=CropRegistration.objects.all(), required=False, allow_null=True)
    variety = serializers.PrimaryKeyRelatedField(queryset=CaneVariety.objects.all(), required=False)
    driver_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    driver_mobile = _OptionalMobileField(max_length=14, required=False, allow_blank=True)
    slip_number = serializers.CharField(max_length=40, required=False, allow_blank=True)
    delivery_date = serializers.DateField(required=False)
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True)


class AssignVehicleSerializer(serializers.Serializer):
    vehicle = serializers.PrimaryKeyRelatedField(queryset=Vehicle.objects.all())
    transporter = serializers.PrimaryKeyRelatedField(
        queryset=Transporter.objects.all(), required=False, allow_null=True, default=None
    )
    driver_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    driver_mobile = _OptionalMobileField(max_length=14, required=False, allow_blank=True)


class ArrivalSerializer(serializers.Serializer):
    arrived_at = serializers.DateTimeField(required=False, allow_null=True, default=None)
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class DeliveryReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)


class ReceiptSerializer(serializers.Serializer):
    factory_name = serializers.CharField()
    copy_number = serializers.IntegerField()
    printed_at = serializers.DateTimeField()
    printed_by = serializers.CharField()
    delivery = DeliveryDetailSerializer()


# --------------------------------------------------------------------------- farmer portal
class OwnDeliverySerializer(serializers.ModelSerializer):
    season = SeasonSummarySerializer()
    variety = VarietyRefSerializer()
    vehicle_number = serializers.CharField(source="vehicle.registration_number", default="")
    crop_number = serializers.CharField(source="crop.registration_number", default="")
    status_label = serializers.CharField(source="get_status_display")
    weighment_status_label = serializers.CharField(source="get_weighment_status_display")

    class Meta:
        model = CaneDelivery
        fields = [
            "id",
            "delivery_number",
            "season",
            "variety",
            "vehicle_number",
            "crop_number",
            "slip_number",
            "delivery_date",
            "arrived_at",
            "status",
            "status_label",
            "weighment_status",
            "weighment_status_label",
            "accepted_weight_kg",
            "status_reason",
        ]


class OwnDeliveryDetailSerializer(OwnDeliverySerializer):
    """A farmer's own delivery with its weighment. Staff names and internal notes are left out."""

    vehicle_type = serializers.CharField(source="vehicle.get_vehicle_type_display", default="")
    transporter_name = serializers.CharField(source="transporter.name", default="")
    weighment = serializers.SerializerMethodField()

    class Meta(OwnDeliverySerializer.Meta):
        fields = [
            *OwnDeliverySerializer.Meta.fields,
            "vehicle_type",
            "transporter_name",
            "driver_name",
            "accepted_at",
            "weighment",
        ]

    def get_weighment(self, delivery) -> dict | None:
        from apps.weighbridge.models import WeighmentStatus

        w = delivery.weighments.filter(status=WeighmentStatus.COMPLETED).select_related("gross_device").first()
        if w is None:
            return None
        return {
            "slip_number": w.slip_number,
            "weighbridge": w.gross_device.code if w.gross_device else "",
            "gross_kg": str(w.effective_gross_kg),
            "gross_at": w.gross_at,
            "tare_kg": str(w.effective_tare_kg),
            "tare_at": w.tare_at,
            "net_kg": str(w.net_kg),
            "confirmed_at": w.confirmed_at,
            "manual": "MANUAL" in (w.gross_source, w.tare_source),
            "corrected": w.effective_gross_kg != w.gross_kg or w.effective_tare_kg != w.tare_kg,
        }
