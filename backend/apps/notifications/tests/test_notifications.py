import pytest

from apps.notifications.services import notify

pytestmark = pytest.mark.django_db
URL = "/api/v1/notifications/"


def test_users_see_only_their_own_notifications(auth_client, make_user):
    client, me = auth_client("FARMER")
    other = make_user("FARMER")
    mine = notify(me, "Payment credited")
    theirs = notify(other, "Not yours")
    titles = [n["title"] for n in client.get(URL).json()["data"]]
    assert "Payment credited" in titles and "Not yours" not in titles
    assert client.get(f"{URL}{theirs.pk}/").status_code == 404
    assert client.post(f"{URL}{theirs.pk}/read/").status_code == 404
    assert client.get(f"{URL}{mine.pk}/").status_code == 200


def test_unread_count_and_mark_read(auth_client):
    client, me = auth_client("ACCOUNTANT")
    before = client.get(f"{URL}unread-count/").json()["data"]["unread"]
    n = notify(me, "Hello")
    notify(me, "Hello again")
    assert client.get(f"{URL}unread-count/").json()["data"]["unread"] == before + 2
    r = client.post(f"{URL}{n.pk}/read/")
    assert r.json()["data"]["is_read"] is True
    assert client.get(URL, {"unread": "true"}).json()["meta"]["pagination"]["total"] == before + 1
    assert client.post(f"{URL}read-all/").json()["data"]["updated"] == before + 1
    assert client.get(f"{URL}unread-count/").json()["data"]["unread"] == 0
