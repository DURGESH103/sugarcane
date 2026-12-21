import os

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import User
from apps.farmers.models import Farmer, RegistrationSource
from apps.farmers.services import lifecycle
from apps.locations.models import District, Taluka, Village

DEMO_LOCATIONS = {
    # district: {taluka: [(village, pincode), ...]}
    "Kolhapur": {
        "Karveer": [("Kalamba", "416007"), ("Uchgaon", "416005"), ("Shiye", "416122")],
        "Hatkanangale": [("Peth Vadgaon", "416112"), ("Kumbhoj", "416111"), ("Hupari", "416203")],
        "Shirol": [("Jaysingpur", "416101"), ("Kurundwad", "416106"), ("Nandani", "416102")],
    },
    "Pune": {
        "Baramati": [("Malegaon Budruk", "413115"), ("Pandare", "413102")],
        "Indapur": [("Bhigwan", "413130"), ("Nimgaon Ketki", "413114")],
    },
}

DEMO_APPLICATIONS = [
    # full name, relative, mobile, village, account number, ifsc
    ("Sakharam Dnyanu Jadhav", "Dnyanu Jadhav", "9800000011", "Kalamba", "30112233445", "SBIN0001234"),
    ("Sunanda Vilas Shinde", "Vilas Shinde", "9800000012", "Kumbhoj", "40122334456", "BKID0000701"),
]


class Command(BaseCommand):
    help = "Development only: demo talukas/villages, the demo farmer's approved record and two pending applications."

    @transaction.atomic
    def handle(self, *args, **opts):
        if not settings.DEBUG and not os.environ.get("ALLOW_DEMO_SEED"):
            raise CommandError("Refusing to seed demo data when DEBUG is off.")
        villages = self._locations()
        admin = User.objects.filter(role__code="SUPER_ADMIN", is_active=True).order_by("pk").first()
        created = 0
        demo_user = User.objects.filter(mobile="9800000007", role__code="FARMER").first()
        if demo_user and not Farmer.objects.filter(user=demo_user).exists():
            # Approval links the existing demo account (see lifecycle._grant_portal_access).
            lifecycle.create_farmer(
                admin,
                {
                    "full_name": demo_user.full_name,
                    "relation_type": "FATHER",
                    "relative_name": "Tukaram More",
                    "mobile": demo_user.mobile,
                    "email": "",
                    "date_of_birth": None,
                    "gender": "MALE",
                    "address_line": "Near Maruti Temple",
                    "village": villages["Uchgaon"],
                    "pincode": "416005",
                },
                {
                    "account_holder_name": demo_user.full_name,
                    "account_number": "20012345678",
                    "ifsc": "MAHB0000123",
                    "bank_name": "Bank of Maharashtra",
                    "branch_name": "Uchgaon",
                },
                source=RegistrationSource.STAFF,
                approve_now=True,
                is_mobile_verified=demo_user.is_mobile_verified,
            )
            created += 1
        for name, relative, mobile, village, account, ifsc in DEMO_APPLICATIONS:
            if Farmer.objects.filter(mobile=mobile).exists():
                continue
            lifecycle.create_farmer(
                None,
                {
                    "full_name": name,
                    "relation_type": "FATHER" if "Vilas" not in relative else "HUSBAND",
                    "relative_name": relative,
                    "mobile": mobile,
                    "email": "",
                    "date_of_birth": None,
                    "gender": "",
                    "address_line": "Main Road",
                    "village": villages[village],
                    "pincode": villages[village].pincode,
                },
                {
                    "account_holder_name": name,
                    "account_number": account,
                    "ifsc": ifsc,
                    "bank_name": "Demo Bank",
                    "branch_name": village,
                },
                source=RegistrationSource.SELF,
                is_mobile_verified=True,
            )
            created += 1
        self.stdout.write(
            self.style.SUCCESS(f"{len(villages)} demo villages ready; {created} farmer record(s) created.")
        )

    def _locations(self) -> dict[str, Village]:
        villages = {}
        for district_name, talukas in DEMO_LOCATIONS.items():
            district = District.objects.get(state__code="MH", name=district_name)
            for taluka_name, rows in talukas.items():
                taluka, _ = Taluka.objects.get_or_create(district=district, name=taluka_name)
                for village_name, pincode in rows:
                    village, _ = Village.objects.get_or_create(
                        taluka=taluka, name=village_name, defaults={"pincode": pincode}
                    )
                    villages[village_name] = village
        return villages
