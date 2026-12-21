"""Load talukas and villages from a CSV with columns: state, district, taluka, village, pincode.

Existing talukas and villages are left as they are (names match case-insensitively), so the
same file can be imported again safely. Districts must already exist.
"""

import csv
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.locations.models import District, Taluka, Village

REQUIRED = {"district", "taluka", "village"}


class Command(BaseCommand):
    help = "Import talukas and villages from a CSV file (state, district, taluka, village, pincode)."

    def add_arguments(self, parser):
        parser.add_argument("csv_path")
        parser.add_argument("--dry-run", action="store_true", help="Check the file without saving anything.")

    def handle(self, *args, csv_path, dry_run=False, **opts):
        path = Path(csv_path)
        if not path.exists():
            raise CommandError(f"File not found: {path}")
        with path.open(encoding="utf-8-sig", newline="") as fh:
            reader = csv.DictReader(fh)
            header = {(h or "").strip().lower() for h in reader.fieldnames or []}
            if not REQUIRED <= header:
                raise CommandError(f"Missing columns: {', '.join(sorted(REQUIRED - header))}")
            rows = [{(k or "").strip().lower(): (val or "").strip() for k, val in row.items()} for row in reader]
        errors, counts = [], {"talukas": 0, "villages": 0}
        with transaction.atomic():
            for line, row in enumerate(rows, start=2):
                if not any(row.values()):
                    continue
                state = row.get("state") or "Maharashtra"
                district = District.objects.filter(name__iexact=row["district"], state__name__iexact=state).first()
                if district is None:
                    errors.append(f"line {line}: district '{row['district']}' not found in {state}")
                    continue
                if not row["taluka"] or not row["village"]:
                    errors.append(f"line {line}: taluka and village are required")
                    continue
                pincode = row.get("pincode", "")
                if pincode and not (len(pincode) == 6 and pincode.isdigit() and pincode[0] != "0"):
                    errors.append(f"line {line}: invalid PIN code '{pincode}'")
                    continue
                taluka = Taluka.objects.filter(district=district, name__iexact=row["taluka"]).first()
                if taluka is None:
                    taluka = Taluka.objects.create(district=district, name=row["taluka"])
                    counts["talukas"] += 1
                if not Village.objects.filter(taluka=taluka, name__iexact=row["village"]).exists():
                    Village.objects.create(taluka=taluka, name=row["village"], pincode=pincode)
                    counts["villages"] += 1
            if errors:
                transaction.set_rollback(True)
                raise CommandError("Nothing was imported:\n  " + "\n  ".join(errors[:50]))
            if dry_run:
                transaction.set_rollback(True)
        verb = "Would add" if dry_run else "Added"
        self.stdout.write(
            self.style.SUCCESS(f"{verb} {counts['talukas']} taluka(s) and {counts['villages']} village(s).")
        )
