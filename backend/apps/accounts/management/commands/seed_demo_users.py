import os

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Role, User

DEMO_USERS = [
    # username, full name, role, email, mobile
    ("admin", "Asha Patil", "SUPER_ADMIN", "admin@sugarcane.local", "9800000001"),
    ("manager", "Ravi Deshmukh", "FACTORY_MANAGER", "manager@sugarcane.local", "9800000002"),
    ("registrar", "Sunita Jadhav", "REGISTRATION_OFFICER", "registrar@sugarcane.local", "9800000003"),
    ("weighbridge", "Mahesh Pawar", "WEIGHBRIDGE_OPERATOR", "weighbridge@sugarcane.local", "9800000004"),
    ("accounts", "Kavita Shinde", "ACCOUNTS_MANAGER", "accounts@sugarcane.local", "9800000005"),
    ("accountant", "Nilesh Kulkarni", "ACCOUNTANT", "accountant@sugarcane.local", "9800000006"),
    (None, "Ganesh More", "FARMER", None, "9800000007"),
]


class Command(BaseCommand):
    help = "Development only: create one demo account per role. Password comes from DEMO_PASSWORD."

    @transaction.atomic
    def handle(self, *args, **opts):
        if not settings.DEBUG and not os.environ.get("ALLOW_DEMO_SEED"):
            raise CommandError("Refusing to seed demo users when DEBUG is off.")
        password = os.environ.get("DEMO_PASSWORD")
        if not password:
            raise CommandError("Set the DEMO_PASSWORD environment variable.")
        created = 0
        for username, name, role_code, email, mobile in DEMO_USERS:
            username = username or mobile
            if User.objects.filter(username=username).exists():
                continue
            user = User(
                username=username, full_name=name, email=email, mobile=mobile, role=Role.objects.get(code=role_code)
            )
            user.set_password(password)
            user.password_changed_at = timezone.now()
            user.save()
            created += 1
        self.stdout.write(self.style.SUCCESS(f"{created} demo user(s) created."))
