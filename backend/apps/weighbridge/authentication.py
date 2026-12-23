"""Authentication for the local weighbridge agent: ``Authorization: Device <key>``.

The key identifies one weighbridge. Only its SHA-256 hash is stored, and issuing a new key
invalidates the old one. Agent requests never carry a user session.
"""

from django.contrib.auth.models import AnonymousUser
from rest_framework import authentication, exceptions
from rest_framework.permissions import BasePermission

from .models import WeighbridgeDevice
from .services.devices import device_for_key


class DeviceKeyAuthentication(authentication.BaseAuthentication):
    keyword = "Device"

    def authenticate(self, request):
        header = authentication.get_authorization_header(request).decode("latin-1")
        if not header.startswith(f"{self.keyword} "):
            return None
        device = device_for_key(header[len(self.keyword) + 1 :].strip())
        if device is None:
            raise exceptions.AuthenticationFailed("Unknown or revoked device key.", code="invalid_device_key")
        return AnonymousUser(), device

    def authenticate_header(self, request):
        return self.keyword


class IsDeviceAgent(BasePermission):
    message = "This endpoint is for the weighbridge agent."

    def has_permission(self, request, view) -> bool:
        return isinstance(request.auth, WeighbridgeDevice)
