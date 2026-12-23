from django.core.management.base import BaseCommand

from apps.notifications.tasks import send_queued


class Command(BaseCommand):
    help = "Send SMS and email messages that are still queued (for example after the task queue was down)."

    def add_arguments(self, parser):
        parser.add_argument("--limit", type=int, default=200)

    def handle(self, *args, **options):
        sent = send_queued(options["limit"])
        self.stdout.write(self.style.SUCCESS(f"Sent {sent} queued message(s)."))
