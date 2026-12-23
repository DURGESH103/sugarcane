"""Payment, delivery and weighment events reach the farmer (and accounts staff for failures)."""

from decimal import Decimal

import pytest
from django.core import mail
from django.utils import timezone

from apps.finance.services import credits, payments
from apps.notifications.models import Notification, NotificationDelivery

pytestmark = pytest.mark.django_db


@pytest.fixture
def credited(make_rate, make_accepted, accountant, season, verified_farmer):
    make_rate("3400.00")
    make_accepted("10000")  # ₹34,000.00
    credits.post_credits(accountant, season_id=season.pk)
    return verified_farmer


def notices(user):
    return list(Notification.objects.filter(user=user).values_list("title", flat=True))


def test_delivery_and_weighment_tell_the_farmer(
    make_arrived, make_accepted, farmer, sms_outbox, django_capture_on_commit_callbacks
):
    with django_capture_on_commit_callbacks(execute=True):
        delivery = make_accepted("12000")
    titles = notices(farmer.user)
    assert "Cane delivery recorded" in titles and "Cane delivery weighed" in titles
    weighed = Notification.objects.get(user=farmer.user, title="Cane delivery weighed")
    assert weighed.link == f"/farmer/cane/deliveries/{delivery.pk}" and "120.00 qtl" in weighed.body
    # Defaults: SMS for the weighment, none for the gate record.
    assert [m["purpose"] for m in sms_outbox if m["to"] == farmer.mobile] == ["DELIVERY_WEIGHED"]


def test_payment_approved_and_paid(credited, accountant, approver, sms_outbox, django_capture_on_commit_callbacks):
    farmer = credited
    with django_capture_on_commit_callbacks(execute=True):
        payment, _ = payments.prepare(accountant, farmer, {"amount": Decimal("20000")})
        payments.approve(approver, payment)
    assert "Payment approved" in notices(farmer.user)
    assert not [m for m in sms_outbox if m["purpose"] == "PAYMENT_APPROVED"]  # SMS off by default

    with django_capture_on_commit_callbacks(execute=True):
        payments.record_paid(accountant, payment, "UTR99887766", timezone.localdate())
    paid_sms = [m for m in sms_outbox if m["purpose"] == "PAYMENT_PAID"]
    assert len(paid_sms) == 1 and "Rs 20000.00" in paid_sms[0]["message"] and "UTR99887766" in paid_sms[0]["message"]
    assert paid_sms[0]["values"][0] == payment.number
    assert Notification.objects.get(user=farmer.user, title="Payment made").link == "/farmer/payments"


def test_failed_payment_tells_farmer_and_accounts_staff(
    credited, accountant, approver, manager, make_user, sms_outbox, django_capture_on_commit_callbacks
):
    farmer = credited
    officer = make_user("REGISTRATION_OFFICER")
    payment, _ = payments.prepare(accountant, farmer, {"amount": Decimal("5000")})
    payments.approve(approver, payment)
    mail.outbox.clear()
    with django_capture_on_commit_callbacks(execute=True):
        payments.record_failed(accountant, payment, "Account closed at the bank")
    assert "Payment failed" in notices(farmer.user)
    assert [m["purpose"] for m in sms_outbox if m["purpose"] == "PAYMENT_FAILED"] == ["PAYMENT_FAILED"]
    staff_title = f"Payment failed: {payment.number}"
    assert staff_title in notices(accountant) and staff_title in notices(approver)  # both prepare payments
    assert staff_title not in notices(officer)
    staff_mail = [m for m in mail.outbox if m.to == [accountant.email]]
    assert len(staff_mail) == 1 and "Account closed" in staff_mail[0].body
    # Staff never receive SMS.
    assert not NotificationDelivery.objects.filter(channel="SMS", user__in=[accountant, approver]).exists()


def test_rolled_back_payment_notifies_nobody(credited, accountant, approver, django_capture_on_commit_callbacks):
    farmer = credited
    payment, _ = payments.prepare(accountant, farmer, {"amount": Decimal("5000")})
    with django_capture_on_commit_callbacks(execute=False):
        payments.approve(approver, payment)
    assert "Payment approved" not in notices(farmer.user)
