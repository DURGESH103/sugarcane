from rest_framework import serializers

from .models import FactoryProfile


class FactoryProfileSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(read_only=True)
    has_logo = serializers.SerializerMethodField()
    updated_by_name = serializers.SerializerMethodField()

    class Meta:
        model = FactoryProfile
        fields = [
            "name",
            "display_name",
            "address",
            "phone",
            "email",
            "gstin",
            "has_logo",
            "updated_at",
            "updated_by_name",
        ]
        read_only_fields = ["display_name", "has_logo", "updated_at", "updated_by_name"]

    def get_has_logo(self, obj) -> bool:
        return bool(obj.logo)

    def get_updated_by_name(self, obj) -> str | None:
        return obj.updated_by.full_name if obj.updated_by_id else None

    def to_internal_value(self, data):
        if "gstin" in data and isinstance(data.get("gstin"), str):
            data = {k: data.get(k) for k in data}  # a plain copy (no deep copy of uploaded files)
            data["gstin"] = data["gstin"].strip().upper()  # before the format check
        return super().to_internal_value(data)

    def validate_phone(self, value: str) -> str:
        value = (value or "").strip()
        if value and not all(ch.isdigit() or ch in " +-()," for ch in value):
            raise serializers.ValidationError("Use digits, spaces and + - ( ) only.")
        return value
