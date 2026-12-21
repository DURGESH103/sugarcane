import getpass
import os

from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.accounts.constants import RoleCode
from apps.accounts.models import Role, User
from apps.accounts.validators import mobile_validator, normalize_mobile


class Command(BaseCommand):
    help = (
        "Create the first Super Admin. The password is prompted for, or read from the "
        "SUPERADMIN_PASSWORD environment variable for non-interactive setups."
    )

    def add_arguments(self, parser):
        parser.add_argument("--username", required=True)
        parser.add_argument("--full-name", required=True)
        parser.add_argument("--email", default=None)
        parser.add_argument("--mobile", default=None)

    @transaction.atomic
    def handle(self, *args, **opts):
        from django.contrib.auth.password_validation import validate_password

        if User.objects.filter(username__iexact=opts["username"]).exists():
            raise CommandError(f"User '{opts['username']}' already exists.")
        mobile = normalize_mobile(opts["mobile"]) or None
        if mobile:
            try:
                mobile_validator(mobile)
            except ValidationError as exc:
                raise CommandError(exc.messages[0])
        if not mobile and not opts["email"]:
            raise CommandError("Provide --email or --mobile so the account can recover its password.")
        password = os.environ.get("SUPERADMIN_PASSWORD")
        if not password:
            password = getpass.getpass("Password: ")
            if password != getpass.getpass("Password (again): "):
                raise CommandError("Passwords do not match.")
        role = Role.objects.get(code=RoleCode.SUPER_ADMIN)
        user = User(
            username=opts["username"], full_name=opts["full_name"], email=opts["email"], mobile=mobile, role=role
        )
        try:
            validate_password(password, user=user)
        except ValidationError as exc:
            raise CommandError(" ".join(exc.messages))
        user.set_password(password)
        user.password_changed_at = timezone.now()
        user.save()
        self.stdout.write(self.style.SUCCESS(f"Super Admin '{user.username}' created."))
