from datetime import UTC, datetime

from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken


class IssuedTokens:
    def __init__(self, access: str, refresh: str, access_expires_at: datetime, refresh_max_age: int):
        self.access = access
        self.refresh = refresh
        self.access_expires_at = access_expires_at
        self.refresh_max_age = refresh_max_age


def issue_tokens(user) -> IssuedTokens:
    """Create a refresh/access pair carrying the user's role and token version."""
    refresh = RefreshToken.for_user(user)
    refresh["tv"] = user.token_version
    refresh["role"] = user.role.code
    access = refresh.access_token
    now = datetime.now(tz=UTC).timestamp()
    return IssuedTokens(
        access=str(access),
        refresh=str(refresh),
        access_expires_at=datetime.fromtimestamp(access["exp"], tz=UTC),
        refresh_max_age=int(refresh["exp"] - now),
    )


def revoke_all_refresh_tokens(user) -> int:
    """Blacklist every outstanding refresh token of ``user``."""
    revoked = 0
    for token in OutstandingToken.objects.filter(user=user).exclude(blacklistedtoken__isnull=False):
        BlacklistedToken.objects.get_or_create(token=token)
        revoked += 1
    return revoked
