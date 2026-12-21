import re

from rest_framework import serializers

from .models import District, State, Taluka, Village

PINCODE_RE = re.compile(r"^[1-9]\d{5}$")


def validate_pincode(value: str) -> str:
    value = (value or "").strip()
    if value and not PINCODE_RE.match(value):
        raise serializers.ValidationError("Enter a valid 6-digit PIN code.")
    return value


class StateSerializer(serializers.ModelSerializer):
    class Meta:
        model = State
        fields = ["id", "code", "name", "is_union_territory"]


class DistrictSerializer(serializers.ModelSerializer):
    class Meta:
        model = District
        fields = ["id", "name", "state"]


class TalukaSerializer(serializers.ModelSerializer):
    class Meta:
        model = Taluka
        fields = ["id", "name", "district", "is_active"]


class TalukaWriteSerializer(serializers.ModelSerializer):
    name = serializers.CharField(max_length=80, trim_whitespace=True)

    class Meta:
        model = Taluka
        fields = ["district", "name", "is_active"]


class VillageSerializer(serializers.ModelSerializer):
    taluka_name = serializers.CharField(source="taluka.name", read_only=True)
    district = serializers.IntegerField(source="taluka.district_id", read_only=True)
    district_name = serializers.CharField(source="taluka.district.name", read_only=True)
    state_name = serializers.CharField(source="taluka.district.state.name", read_only=True)

    class Meta:
        model = Village
        fields = [
            "id",
            "name",
            "pincode",
            "is_active",
            "taluka",
            "taluka_name",
            "district",
            "district_name",
            "state_name",
        ]


class VillageWriteSerializer(serializers.ModelSerializer):
    name = serializers.CharField(max_length=100, trim_whitespace=True)
    pincode = serializers.CharField(max_length=6, required=False, allow_blank=True, validators=[validate_pincode])

    class Meta:
        model = Village
        fields = ["taluka", "name", "pincode", "is_active"]


class LocationSummarySerializer(serializers.Serializer):
    """Read-only address context embedded in farmer records."""

    village = serializers.IntegerField(source="id")
    village_name = serializers.CharField(source="name")
    taluka = serializers.IntegerField(source="taluka_id")
    taluka_name = serializers.CharField(source="taluka.name")
    district = serializers.IntegerField(source="taluka.district_id")
    district_name = serializers.CharField(source="taluka.district.name")
    state = serializers.IntegerField(source="taluka.district.state_id")
    state_name = serializers.CharField(source="taluka.district.state.name")
