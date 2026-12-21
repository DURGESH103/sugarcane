from django.apps import AppConfig


class AccountsConfig(AppConfig):
    name = "apps.accounts"
    label = "accounts"
    verbose_name = "Accounts and access control"

    def ready(self) -> None:
        from . import checks  # noqa: F401 - registers system checks
