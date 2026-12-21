from django.conf import settings
from django.core.checks import Warning, register


@register()
def sms_backend_check(app_configs, **kwargs):
    issues = []
    dev_backends = ("ConsoleSMSBackend", "FileSMSBackend", "LocMemSMSBackend")
    if not settings.DEBUG and settings.SMS_BACKEND.endswith(dev_backends):
        issues.append(
            Warning(
                "SMS_BACKEND is a development backend while DEBUG is off: OTPs will not reach users.",
                hint="Configure a real SMS provider backend before going live.",
                id="sugarcane.W001",
            )
        )
    return issues


@register()
def field_encryption_check(app_configs, **kwargs):
    from django.core.checks import Error

    from apps.core import crypto

    if crypto.is_configured():
        return []
    message = "FIELD_ENCRYPTION_KEYS and FIELD_HASH_KEY must be set to store bank account details."
    hint = "Generate them as described in backend/.env.example."
    if settings.DEBUG:
        return [Warning(message, hint=hint, id="sugarcane.W002")]
    return [Error(message, hint=hint, id="sugarcane.E001")]
