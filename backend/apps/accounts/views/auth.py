"""Authentication endpoints: password and OTP sign-in, refresh, logout, password flows, profile."""

import logging

from django.db import transaction
from django.http import FileResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import status
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError

from .. import serializers as s
from ..cookies import clear_auth_cookies, enforce_csrf, get_refresh_cookie, set_auth_cookies
from ..models import User
from ..services import auth_service, password_service, photo_service, user_service
from ..throttles import LoginThrottle, OTPThrottle, PasswordThrottle, RefreshThrottle
from ..tokens import IssuedTokens, issue_tokens

logger = logging.getLogger("sugarcane.auth")
TAG = ["Authentication"]


def _session_response(user: User, tokens: IssuedTokens, status_code=status.HTTP_200_OK) -> Response:
    body = {"access": tokens.access, "access_expires_at": tokens.access_expires_at, "user": s.MeSerializer(user).data}
    response = Response(body, status=status_code)
    set_auth_cookies(response, tokens.refresh, tokens.refresh_max_age)
    return response


class _PublicAuthView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]


class LoginView(_PublicAuthView):
    throttle_classes = [LoginThrottle]

    @extend_schema(
        tags=TAG,
        summary="Sign in with username/email (admin, staff) or mobile number (farmer) and password",
        description="Returns an access token. The refresh token is set as an HttpOnly cookie.",
        request=s.LoginSerializer,
        responses={
            200: s.AuthTokenResponseSerializer,
            400: OpenApiResponse(description="Invalid credentials"),
            423: OpenApiResponse(description="Account locked"),
        },
    )
    def post(self, request):
        data = s.LoginSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = auth_service.login_with_password(**data.validated_data)
        tokens = auth_service.complete_login(user, method="password")
        return _session_response(user, tokens)


class OTPRequestView(_PublicAuthView):
    throttle_classes = [OTPThrottle]

    @extend_schema(
        tags=TAG,
        summary="Send a sign-in code to a farmer's mobile number",
        request=s.OTPRequestSerializer,
        responses={200: s.OTPIssuedResponseSerializer},
    )
    def post(self, request):
        data = s.OTPRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(auth_service.request_login_otp(data.validated_data["mobile"]))


class OTPLoginView(_PublicAuthView):
    throttle_classes = [LoginThrottle]

    @extend_schema(
        tags=TAG,
        summary="Sign in as a farmer with the code sent by SMS",
        request=s.OTPLoginSerializer,
        responses={200: s.AuthTokenResponseSerializer},
    )
    def post(self, request):
        data = s.OTPLoginSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = auth_service.login_with_otp(**data.validated_data)
        tokens = auth_service.complete_login(user, method="otp")
        return _session_response(user, tokens)


class RefreshView(_PublicAuthView):
    throttle_classes = [RefreshThrottle]

    @extend_schema(
        tags=TAG,
        summary="Get a new access token using the refresh cookie",
        description="Requires the `sc_refresh` cookie and an `X-CSRF-Token` header equal to the `sc_csrf` cookie. The refresh token is rotated.",
        request=None,
        responses={200: s.AuthTokenResponseSerializer, 401: OpenApiResponse(description="No valid session")},
    )
    def post(self, request):
        raw = get_refresh_cookie(request)
        if not raw:
            raise ServiceError("You are not signed in.", code="not_authenticated", status_code=401)
        enforce_csrf(request)
        try:
            with transaction.atomic():
                refresh = RefreshToken(raw)  # verifies signature, expiry and blacklist
                user = User.objects.select_related("role").filter(pk=refresh.get("user_id")).first()
                if user is None or not user.is_active or refresh.get("tv") != user.token_version:
                    raise TokenError("session revoked")
                refresh.blacklist()
                tokens = issue_tokens(user)
        except TokenError as exc:
            if "blacklisted" in str(exc).lower():
                audit.record(AuditAction.TOKEN_REUSE, changes={"detail": "refresh token already used or revoked"})
            response = Response(
                {
                    "success": False,
                    "error": {
                        "code": "session_expired",
                        "message": "Your session has ended. Please sign in again.",
                        "fields": {},
                    },
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )
            clear_auth_cookies(response)
            return response
        return _session_response(user, tokens)


class LogoutView(_PublicAuthView):
    @extend_schema(tags=TAG, summary="Sign out of this device", request=None, responses={204: None})
    def post(self, request):
        raw = get_refresh_cookie(request)
        if raw:
            enforce_csrf(request)
            try:
                refresh = RefreshToken(raw)
                user = User.objects.filter(pk=refresh.get("user_id")).first()
                refresh.blacklist()
                if user:
                    audit.record(AuditAction.LOGOUT, actor=user, entity=user)
            except TokenError:
                pass  # already invalid; still clear cookies
        response = Response(status=status.HTTP_204_NO_CONTENT)
        clear_auth_cookies(response)
        return response


class ForgotPasswordView(_PublicAuthView):
    throttle_classes = [PasswordThrottle]

    @extend_schema(
        tags=TAG,
        summary="Send a password reset code",
        request=s.ForgotPasswordSerializer,
        responses={200: s.OTPIssuedResponseSerializer},
    )
    def post(self, request):
        data = s.ForgotPasswordSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(password_service.request_reset(data.validated_data["identifier"]))


class ResetPasswordView(_PublicAuthView):
    throttle_classes = [PasswordThrottle]

    @extend_schema(
        tags=TAG,
        summary="Set a new password using the reset code",
        request=s.ResetPasswordSerializer,
        responses={200: s.DetailResponseSerializer},
    )
    def post(self, request):
        data = s.ResetPasswordSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        password_service.reset_with_otp(**data.validated_data)
        return Response({"detail": "Your password has been reset. Please sign in with your new password."})


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=TAG,
        summary="Change my password",
        description="Signs out every other session and returns a fresh session for this device.",
        request=s.ChangePasswordSerializer,
        responses={200: s.AuthTokenResponseSerializer},
    )
    def post(self, request):
        data = s.ChangePasswordSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = password_service.change_password(request.user, **data.validated_data)
        return _session_response(user, issue_tokens(user))


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=TAG, summary="My account, role and effective permissions", responses={200: s.MeSerializer})
    def get(self, request):
        return Response(s.MeSerializer(request.user).data)

    @extend_schema(
        tags=TAG, summary="Update my name or email", request=s.ProfileUpdateSerializer, responses={200: s.MeSerializer}
    )
    def patch(self, request):
        data = s.ProfileUpdateSerializer(data=request.data, context={"request": request})
        data.is_valid(raise_exception=True)
        user = user_service.update_profile(request.user, **data.validated_data)
        return Response(s.MeSerializer(user).data)


def photo_response(user: User) -> FileResponse:
    """Serve a user's profile photo (only ever through an authenticated, permission-checked view)."""
    if not user.photo:
        raise ServiceError("No profile photo has been added.", code="not_found", status_code=404)
    response = FileResponse(user.photo.open("rb"), content_type="image/jpeg")
    response["Cache-Control"] = "private, max-age=3600"
    response["X-Content-Type-Options"] = "nosniff"
    return response


class MePhotoView(APIView):
    """Every signed-in user, staff or farmer, manages their own profile photo."""

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser]

    @extend_schema(tags=TAG, summary="My profile photo", responses={(200, "image/jpeg"): OpenApiTypes.BINARY})
    def get(self, request):
        return photo_response(request.user)

    @extend_schema(
        tags=TAG,
        summary="Add or replace my profile photo",
        description="JPEG or PNG up to 5 MB. Cropped to a 512 px square; location and camera data are removed.",
        request={"multipart/form-data": s.PhotoUploadSerializer},
        responses={200: s.MeSerializer},
    )
    def put(self, request):
        data = s.PhotoUploadSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = photo_service.set_photo(request.user, data.validated_data["photo"])
        return Response(s.MeSerializer(user).data)

    @extend_schema(tags=TAG, summary="Remove my profile photo", request=None, responses={200: s.MeSerializer})
    def delete(self, request):
        user = photo_service.remove_photo(request.user)
        return Response(s.MeSerializer(user).data)
