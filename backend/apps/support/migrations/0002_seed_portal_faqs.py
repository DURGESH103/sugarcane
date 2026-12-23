"""Starter help questions about using this portal (not factory policy). Admins can edit or retire them."""

from django.db import migrations

FAQS = [
    (
        10,
        "How do I sign in?",
        "Open the farmer sign-in page, enter your registered mobile number and choose 'SMS code'. "
        "Type the 6-digit code you receive. You can also set a password with 'Forgot password?' and sign in with it.",
    ),
    (
        20,
        "Why can't I change my name, mobile number or bank account myself?",
        "These details are verified by the factory. Go to Me → Change my details, enter the new values and a reason. "
        "Factory staff check the request; your details change only after they approve it. A new bank account has to be verified again.",
    ),
    (
        30,
        "When does a delivery show its weight?",
        "Your delivery shows the accepted weight after the weighbridge confirms both weighings (loaded and empty). "
        "Open the delivery under Cane to see the weighment slip.",
    ),
    (
        40,
        "How is the amount for my cane worked out?",
        "Accepted tonnes multiplied by the cane rate approved by the factory for your season and variety. "
        "Payments → Rates applied shows the rate used. Advances, deductions and payments already made are listed separately.",
    ),
    (
        50,
        "How do I raise a complaint?",
        "Go to Help → Complaints → New complaint. Choose the topic, describe the problem and attach a photo if it helps. "
        "You get a notice in the app when the factory replies, and an SMS when it is resolved.",
    ),
    (
        60,
        "Can I see my information without internet?",
        "Yes, the pages you opened recently are kept on your phone and shown when you are offline, marked as saved information. "
        "Sending complaints or requests needs a connection. Signing out removes the saved information from the phone.",
    ),
]


def seed(apps, schema_editor):
    FAQ = apps.get_model("support", "FAQ")
    for order, question, answer in FAQS:
        FAQ.objects.get_or_create(question=question, defaults={"answer": answer, "order": order})


def unseed(apps, schema_editor):
    apps.get_model("support", "FAQ").objects.filter(question__in=[q for _, q, _ in FAQS]).delete()


class Migration(migrations.Migration):
    dependencies = [("support", "0001_initial")]
    operations = [migrations.RunPython(seed, unseed)]
