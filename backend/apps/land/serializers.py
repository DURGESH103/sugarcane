from decimal import Decimal

from rest_framework import serializers

from apps.farmers.models import Farmer
from apps.locations.models import Village
from apps.locations.serializers import LocationSummarySerializer
from apps.seasons.models import Season
from apps.seasons.serializers import SeasonSummarySerializer

from .models import (
    AREA_MIN,
    AreaUnit,
    CaneVariety,
    CropRegistration,
    CropStatusHistory,
    CropType,
    IrrigationType,
    LandRecord,
)

AREA_MAX = Decimal("99999999.9999")


# --------------------------------------------------------------------------- shared references
class FarmerRefSerializer(serializers.ModelSerializer):
    """Who a land record, crop or delivery belongs to."""

    status_label = serializers.CharField(source="get_status_display")
    village_name = serializers.CharField(source="village.name")

    class Meta:
        model = Farmer
        fields = [
            "id",
            "farmer_code",
            "application_ref",
            "full_name",
            "relative_name",
            "mobile",
            "status",
            "status_label",
            "village_name",
        ]


class VarietyRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = CaneVariety
        fields = ["id", "code", "name"]


class AreaUnitRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = AreaUnit
        fields = ["id", "code", "name"]


# --------------------------------------------------------------------------- masters
class CaneVarietySerializer(serializers.ModelSerializer):
    class Meta:
        model = CaneVariety
        fields = ["id", "code", "name", "description", "is_active", "created_at", "updated_at"]


class CaneVarietyWriteSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=30)
    name = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    description = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    is_active = serializers.BooleanField(required=False, default=True)

    def validate_code(self, value):
        value = " ".join(value.split())
        if len(value) < 2:
            raise serializers.ValidationError("Enter the variety code, for example Co 0238.")
        return value


class AreaUnitSerializer(serializers.ModelSerializer):
    class Meta:
        model = AreaUnit
        fields = ["id", "code", "name", "hectares_per_unit", "is_system", "is_active", "created_at", "updated_at"]


class AreaUnitWriteSerializer(serializers.Serializer):
    code = serializers.RegexField(
        r"^[A-Za-z][A-Za-z0-9_]{1,19}$",
        max_length=20,
        error_messages={"invalid": "Use 2 to 20 letters, digits or underscores, starting with a letter."},
    )
    name = serializers.CharField(max_length=60)
    hectares_per_unit = serializers.DecimalField(
        max_digits=18,
        decimal_places=10,
        required=False,
        allow_null=True,
        default=None,
        min_value=Decimal("0.0000000001"),
    )
    is_active = serializers.BooleanField(required=False, default=True)


# --------------------------------------------------------------------------- land
class _CropBriefSerializer(serializers.ModelSerializer):
    season = SeasonSummarySerializer()
    variety = VarietyRefSerializer()
    status_label = serializers.CharField(source="get_status_display")
    crop_type_label = serializers.CharField(source="get_crop_type_display")

    class Meta:
        model = CropRegistration
        fields = [
            "id",
            "registration_number",
            "season",
            "variety",
            "crop_type",
            "crop_type_label",
            "planting_date",
            "planted_area",
            "planted_area_hectares",
            "expected_harvest_date",
            "harvest_completed_on",
            "status",
            "status_label",
        ]


class LandRecordSerializer(serializers.ModelSerializer):
    farmer = FarmerRefSerializer()
    location = LocationSummarySerializer(source="village")
    area_unit = AreaUnitRefSerializer()
    irrigation_type_label = serializers.CharField(source="get_irrigation_type_display")
    open_crops = serializers.SerializerMethodField()

    class Meta:
        model = LandRecord
        fields = [
            "id",
            "farmer",
            "location",
            "survey_number",
            "khata_number",
            "area",
            "area_unit",
            "area_hectares",
            "irrigation_type",
            "irrigation_type_label",
            "remarks",
            "is_active",
            "archived_at",
            "archive_reason",
            "open_crops",
            "created_at",
            "updated_at",
        ]

    def get_open_crops(self, land) -> list[dict]:
        crops = [c for c in land.crops.all() if c.is_open]
        return _CropBriefSerializer(crops, many=True).data


class CoHolderSerializer(serializers.ModelSerializer):
    farmer = FarmerRefSerializer()
    area_unit = AreaUnitRefSerializer()

    class Meta:
        model = LandRecord
        fields = ["id", "farmer", "area", "area_unit", "khata_number"]


class LandDetailSerializer(LandRecordSerializer):
    crops = _CropBriefSerializer(many=True)
    same_plot_elsewhere = serializers.SerializerMethodField()
    created_by_name = serializers.CharField(source="created_by.full_name", default="")
    archived_by_name = serializers.CharField(source="archived_by.full_name", default="")

    class Meta(LandRecordSerializer.Meta):
        fields = [
            *LandRecordSerializer.Meta.fields,
            "crops",
            "same_plot_elsewhere",
            "created_by_name",
            "archived_by_name",
        ]

    def get_same_plot_elsewhere(self, land) -> list[dict]:
        from .services.land import same_plot_elsewhere

        return CoHolderSerializer(
            same_plot_elsewhere(land).select_related("farmer__village", "area_unit"), many=True
        ).data


class LandWriteSerializer(serializers.Serializer):
    farmer = serializers.PrimaryKeyRelatedField(queryset=Farmer.objects.all(), required=False)
    village = serializers.PrimaryKeyRelatedField(
        queryset=Village.objects.select_related("taluka").filter(is_active=True, taluka__is_active=True)
    )
    survey_number = serializers.CharField(max_length=50)
    khata_number = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    area = serializers.DecimalField(max_digits=12, decimal_places=4, min_value=AREA_MIN, max_value=AREA_MAX)
    area_unit = serializers.PrimaryKeyRelatedField(queryset=AreaUnit.objects.filter(is_active=True))
    irrigation_type = serializers.ChoiceField(
        choices=IrrigationType.choices, required=False, allow_blank=True, default=""
    )
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")

    def validate_survey_number(self, value):
        value = " ".join(value.split())
        if not value:
            raise serializers.ValidationError("Enter the survey or khesra number.")
        return value

    def validate_khata_number(self, value):
        return " ".join(value.split())


class LandReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)


# --------------------------------------------------------------------------- crops
class _LandRefSerializer(serializers.ModelSerializer):
    village_name = serializers.CharField(source="village.name")
    area_unit = AreaUnitRefSerializer()

    class Meta:
        model = LandRecord
        fields = ["id", "survey_number", "khata_number", "village", "village_name", "area", "area_unit", "is_active"]


class CropSerializer(serializers.ModelSerializer):
    land = _LandRefSerializer()
    farmer = FarmerRefSerializer()
    season = SeasonSummarySerializer()
    variety = VarietyRefSerializer()
    crop_type_label = serializers.CharField(source="get_crop_type_display")
    status_label = serializers.CharField(source="get_status_display")
    delivery_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = CropRegistration
        fields = [
            "id",
            "registration_number",
            "land",
            "farmer",
            "season",
            "variety",
            "crop_type",
            "crop_type_label",
            "planting_date",
            "planted_area",
            "planted_area_hectares",
            "expected_harvest_date",
            "status",
            "status_label",
            "harvest_started_on",
            "harvest_completed_on",
            "status_reason",
            "remarks",
            "delivery_count",
            "created_at",
            "updated_at",
        ]


class CropHistorySerializer(serializers.ModelSerializer):
    from_status_label = serializers.SerializerMethodField()
    to_status_label = serializers.CharField(source="get_to_status_display")

    class Meta:
        model = CropStatusHistory
        fields = [
            "id",
            "from_status",
            "from_status_label",
            "to_status",
            "to_status_label",
            "actor_label",
            "remarks",
            "created_at",
        ]

    def get_from_status_label(self, obj) -> str:
        return obj.get_from_status_display() if obj.from_status else ""


class CropWriteSerializer(serializers.Serializer):
    land = serializers.PrimaryKeyRelatedField(queryset=LandRecord.objects.all(), required=False)
    season = serializers.PrimaryKeyRelatedField(queryset=Season.objects.all(), required=False)
    variety = serializers.PrimaryKeyRelatedField(queryset=CaneVariety.objects.all())
    crop_type = serializers.ChoiceField(choices=CropType.choices, required=False, default=CropType.PLANT)
    planting_date = serializers.DateField()
    planted_area = serializers.DecimalField(max_digits=12, decimal_places=4, min_value=AREA_MIN, max_value=AREA_MAX)
    expected_harvest_date = serializers.DateField()
    harvest_completed_on = serializers.DateField(required=False, allow_null=True, default=None)
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class CropDateActionSerializer(serializers.Serializer):
    date = serializers.DateField(required=False, allow_null=True, default=None)
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


# --------------------------------------------------------------------------- farmer portal
class OwnCropSerializer(_CropBriefSerializer):
    class Meta(_CropBriefSerializer.Meta):
        fields = [*_CropBriefSerializer.Meta.fields, "harvest_started_on"]


class OwnLandSerializer(serializers.ModelSerializer):
    location = LocationSummarySerializer(source="village")
    area_unit = AreaUnitRefSerializer()
    irrigation_type_label = serializers.CharField(source="get_irrigation_type_display")
    crops = OwnCropSerializer(many=True)

    class Meta:
        model = LandRecord
        fields = [
            "id",
            "location",
            "survey_number",
            "khata_number",
            "area",
            "area_unit",
            "area_hectares",
            "irrigation_type",
            "irrigation_type_label",
            "crops",
        ]
