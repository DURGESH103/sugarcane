from rest_framework import serializers

from .models import Season, season_code_validator


class SeasonSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = Season
        fields = [
            "id",
            "name",
            "code",
            "start_date",
            "end_date",
            "status",
            "status_label",
            "opened_at",
            "closed_at",
            "remarks",
            "created_at",
            "updated_at",
        ]


class SeasonWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=30)
    code = serializers.CharField(max_length=8)
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")

    def validate_name(self, value):
        value = value.strip()
        if len(value) < 4:
            raise serializers.ValidationError("Enter the season name, for example 2026-27.")
        return value

    def validate_code(self, value):
        value = value.strip().upper()
        season_code_validator(value)
        return value


class SeasonSummarySerializer(serializers.ModelSerializer):
    """Compact season reference embedded in crops and deliveries."""

    status_label = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = Season
        fields = ["id", "name", "code", "status", "status_label"]


class SeasonRemarksSerializer(serializers.Serializer):
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class SeasonReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)
