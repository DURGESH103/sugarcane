from django.urls import path

from ..views import auth as v

urlpatterns = [
    path("login/", v.LoginView.as_view(), name="auth-login"),
    path("otp/request/", v.OTPRequestView.as_view(), name="auth-otp-request"),
    path("otp/verify/", v.OTPLoginView.as_view(), name="auth-otp-verify"),
    path("token/refresh/", v.RefreshView.as_view(), name="auth-refresh"),
    path("logout/", v.LogoutView.as_view(), name="auth-logout"),
    path("password/forgot/", v.ForgotPasswordView.as_view(), name="auth-password-forgot"),
    path("password/reset/", v.ResetPasswordView.as_view(), name="auth-password-reset"),
    path("password/change/", v.ChangePasswordView.as_view(), name="auth-password-change"),
    path("me/", v.MeView.as_view(), name="auth-me"),
    path("me/photo/", v.MePhotoView.as_view(), name="auth-me-photo"),
]
