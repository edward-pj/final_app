"""QueueHero backend end-to-end tests."""
import time
import pytest
import requests

from conftest import BASE_URL, no_object_id


# =============================
# Health
# =============================
def test_health_root(api_client):
    r = api_client.get(f"{BASE_URL}/api/")
    assert r.status_code == 200
    data = r.json()
    assert data.get("status") == "ok"
    assert no_object_id(data)


# =============================
# Auth
# =============================
class TestAuth:
    def test_send_otp_success(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/auth/send-otp",
                            json={"phone": "9999999901", "country_code": "+91"})
        assert r.status_code == 200
        data = r.json()
        assert data.get("success") is True
        assert "OTP sent" in data.get("message", "")

    def test_verify_otp_invalid_format(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/auth/verify-otp",
                            json={"phone": "9999999902", "country_code": "+91",
                                  "otp": "abc", "accepted_terms": True})
        assert r.status_code == 400

    def test_verify_otp_terms_not_accepted(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/auth/verify-otp",
                            json={"phone": "9999999903", "country_code": "+91",
                                  "otp": "123456", "accepted_terms": False})
        assert r.status_code == 400

    def test_verify_otp_success_returns_token_user_isnew(self, auth_user):
        assert auth_user["token"]
        assert auth_user["user"]["phone"].startswith("+91")
        assert auth_user["is_new"] is True
        assert no_object_id(auth_user["user"])

    def test_verify_otp_existing_user_is_new_false(self, api_client, auth_user):
        # Re-verify with same phone -> is_new=False
        r = api_client.post(f"{BASE_URL}/api/auth/verify-otp",
                            json={"phone": auth_user["phone"].replace("+91", ""),
                                  "country_code": "+91", "otp": "123456",
                                  "accepted_terms": True})
        # wait: phone in fixture stored as "+91xxxxxxxxxx" full. Extract base number.
        # auth_user["phone"] is 10 digits. So pass as-is.
        assert r.status_code == 200
        assert r.json().get("is_new") is False

    def test_me_requires_auth(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/auth/me")
        assert r.status_code == 401

    def test_me_invalid_token(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/auth/me",
                           headers={"Authorization": "Bearer invalid.token.here"})
        assert r.status_code == 401

    def test_me_success(self, api_client, auth_headers, auth_user):
        r = api_client.get(f"{BASE_URL}/api/auth/me", headers=auth_headers)
        assert r.status_code == 200
        u = r.json()
        assert u["id"] == auth_user["user"]["id"]
        assert no_object_id(u)


# =============================
# Wallet
# =============================
class TestWallet:
    def test_wallet_requires_auth(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/wallet")
        assert r.status_code == 401

    def test_wallet_initial_state(self, api_client, auth_headers):
        r = api_client.get(f"{BASE_URL}/api/wallet", headers=auth_headers)
        assert r.status_code == 200
        w = r.json()
        for k in ("balance", "locked", "available", "min_balance_required"):
            assert k in w
        assert w["min_balance_required"] == 500
        assert w["currency"] == "INR"
        assert w["is_withdrawable"] is False

    def test_wallet_topup_rejects_below_min(self, api_client, auth_headers):
        r = api_client.post(f"{BASE_URL}/api/wallet/topup",
                            json={"amount": 50, "method": "card"},
                            headers=auth_headers)
        assert r.status_code == 400

    def test_wallet_topup_rejects_above_max(self, api_client, auth_headers):
        r = api_client.post(f"{BASE_URL}/api/wallet/topup",
                            json={"amount": 100000, "method": "card"},
                            headers=auth_headers)
        assert r.status_code == 400

    def test_wallet_topup_success_increases_balance(self, api_client, auth_headers):
        before = api_client.get(f"{BASE_URL}/api/wallet", headers=auth_headers).json()["balance"]
        r = api_client.post(f"{BASE_URL}/api/wallet/topup",
                            json={"amount": 500, "method": "upi"},
                            headers=auth_headers)
        assert r.status_code == 200
        body = r.json()
        assert body["success"] is True
        assert body["transaction"]["type"] == "topup"
        assert no_object_id(body)
        after = api_client.get(f"{BASE_URL}/api/wallet", headers=auth_headers).json()["balance"]
        assert after == before + 500

    def test_transactions_sorted_desc(self, api_client, auth_headers):
        r = api_client.get(f"{BASE_URL}/api/wallet/transactions", headers=auth_headers)
        assert r.status_code == 200
        txns = r.json()
        assert isinstance(txns, list)
        assert len(txns) >= 1
        for t in txns:
            assert "_id" not in t
        dates = [t["created_at"] for t in txns]
        assert dates == sorted(dates, reverse=True)


# =============================
# Categories & Standers
# =============================
class TestCatalog:
    def test_categories_returns_five(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/categories")
        assert r.status_code == 200
        cats = r.json()
        assert len(cats) == 5
        names = {c["name"] for c in cats}
        assert {"Restaurant", "Government", "Event", "Product Launch", "Other"} == names

    def test_standers_nearby_requires_auth(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/standers/nearby")
        assert r.status_code == 401

    def test_standers_nearby_returns_six(self, api_client, auth_headers):
        r = api_client.get(f"{BASE_URL}/api/standers/nearby?lat=19.07&lng=72.87",
                           headers=auth_headers)
        assert r.status_code == 200
        arr = r.json()
        assert len(arr) == 6
        for s in arr:
            assert "id" in s and "lat" in s and "lng" in s
            assert s["price_per_min"] == 5
            assert no_object_id(s)

    def test_get_stander_by_id(self, api_client, auth_headers):
        r = api_client.get(f"{BASE_URL}/api/standers/s_arjun", headers=auth_headers)
        assert r.status_code == 200
        s = r.json()
        assert s["id"] == "s_arjun"
        assert s["name"] == "Arjun M."

    def test_get_stander_not_found(self, api_client, auth_headers):
        r = api_client.get(f"{BASE_URL}/api/standers/unknown_x",
                           headers=auth_headers)
        assert r.status_code == 404

    def test_destinations_search_no_query(self, api_client, auth_headers):
        r = api_client.get(f"{BASE_URL}/api/destinations/search", headers=auth_headers)
        assert r.status_code == 200
        assert isinstance(r.json(), list) and len(r.json()) > 0

    def test_destinations_search_with_query(self, api_client, auth_headers):
        r = api_client.get(f"{BASE_URL}/api/destinations/search?q=taj",
                           headers=auth_headers)
        assert r.status_code == 200
        res = r.json()
        assert all("taj" in (d["name"] + d["address"]).lower() for d in res)


# =============================
# Bookings - insufficient balance
# =============================
class TestBookingInsufficient:
    def test_booking_fails_without_min_balance(self, api_client, auth_headers):
        # fresh user via auth_user fixture would have 500 topup from wallet_topup_success test.
        # Instead register a NEW user to ensure 0 balance.
        import random
        phone = "9" + "".join(str(random.randint(0, 9)) for _ in range(9))
        api_client.post(f"{BASE_URL}/api/auth/send-otp",
                        json={"phone": phone, "country_code": "+91"})
        v = api_client.post(f"{BASE_URL}/api/auth/verify-otp",
                            json={"phone": phone, "country_code": "+91",
                                  "otp": "123456", "accepted_terms": True}).json()
        hdr = {"Authorization": f"Bearer {v['token']}",
               "Content-Type": "application/json"}
        payload = {
            "stander_id": "s_arjun",
            "destination_name": "Taj",
            "destination_address": "Mumbai",
            "destination_lat": 18.92, "destination_lng": 72.83,
            "category": "restaurant", "duration_minutes": 30,
            "instructions": "", "prompt_people_thresholds": [10, 5, 1],
        }
        r = api_client.post(f"{BASE_URL}/api/bookings", json=payload, headers=hdr)
        assert r.status_code == 400
        assert "500" in r.json().get("detail", "") or "balance" in r.json().get("detail", "").lower()


# =============================
# Full booking lifecycle (requires funded_user)
# =============================
@pytest.fixture(scope="class")
def booking_ctx(api_client, funded_user):
    """Create a booking and keep context for subsequent tests in the class."""
    hdr = {"Authorization": f"Bearer {funded_user['token']}",
           "Content-Type": "application/json"}
    payload = {
        "stander_id": "s_arjun",
        "destination_name": "Taj Mahal Palace",
        "destination_address": "Apollo Bunder, Colaba, Mumbai",
        "destination_lat": 18.9217, "destination_lng": 72.8332,
        "category": "restaurant", "duration_minutes": 30,
        "instructions": "Test run", "prompt_people_thresholds": [10, 5, 1],
    }
    r = api_client.post(f"{BASE_URL}/api/bookings", json=payload, headers=hdr)
    assert r.status_code == 200, r.text
    booking = r.json()
    return {"headers": hdr, "booking": booking, "id": booking["id"]}


class TestBookingLifecycle:
    def test_create_booking_locks_funds(self, api_client, funded_user, booking_ctx):
        b = booking_ctx["booking"]
        assert b["status"] == "dispatched"
        assert b["stander_id"] == "s_arjun"
        assert b["locked_amount"] == 30 * 5 + int(30 * 5 * 0.2)  # 180
        assert "_id" not in b
        # wallet should reflect lock
        w = api_client.get(f"{BASE_URL}/api/wallet", headers=booking_ctx["headers"]).json()
        assert w["locked"] >= b["locked_amount"]

    def test_initial_timeline_entry_exists(self, api_client, booking_ctx):
        r = api_client.get(f"{BASE_URL}/api/bookings/{booking_ctx['id']}/timeline",
                           headers=booking_ctx["headers"])
        assert r.status_code == 200
        entries = r.json()
        assert len(entries) >= 1
        assert entries[0]["step"] == "dispatched"

    def test_booking_notification_pushed(self, api_client, booking_ctx):
        r = api_client.get(f"{BASE_URL}/api/notifications",
                           headers=booking_ctx["headers"])
        assert r.status_code == 200
        notes = r.json()
        assert any(n.get("booking_id") == booking_ctx["id"] for n in notes)

    def test_list_bookings_active_filter(self, api_client, booking_ctx):
        r = api_client.get(f"{BASE_URL}/api/bookings?status=active",
                           headers=booking_ctx["headers"])
        assert r.status_code == 200
        ids = [b["id"] for b in r.json()]
        assert booking_ctx["id"] in ids

    def test_get_booking_by_id(self, api_client, booking_ctx):
        r = api_client.get(f"{BASE_URL}/api/bookings/{booking_ctx['id']}",
                           headers=booking_ctx["headers"])
        assert r.status_code == 200
        assert r.json()["id"] == booking_ctx["id"]

    def test_extend_booking_locks_extra(self, api_client, booking_ctx):
        r = api_client.post(f"{BASE_URL}/api/bookings/{booking_ctx['id']}/extend",
                            json={"extra_minutes": 10}, headers=booking_ctx["headers"])
        assert r.status_code == 200
        data = r.json()
        assert len(data["extensions"]) == 1
        assert data["duration_minutes"] == 40

    def test_simulate_next_advances_status(self, api_client, booking_ctx):
        flow = ["arrived", "in_line", "nearing_front", "handoff_ready"]
        for expected in flow:
            r = api_client.post(f"{BASE_URL}/api/bookings/{booking_ctx['id']}/simulate-next",
                                headers=booking_ctx["headers"])
            assert r.status_code == 200, r.text
            b = r.json()
            assert b["status"] == expected

        # timeline should have photo_urls for arrived/in_line/nearing_front
        tl = api_client.get(f"{BASE_URL}/api/bookings/{booking_ctx['id']}/timeline",
                            headers=booking_ctx["headers"]).json()
        steps_with_photo = {e["step"] for e in tl if e.get("photo_url")}
        assert {"arrived", "in_line", "nearing_front"} & steps_with_photo

    def test_qr_rotating_format(self, api_client, booking_ctx):
        r = api_client.get(f"{BASE_URL}/api/bookings/{booking_ctx['id']}/qr",
                           headers=booking_ctx["headers"])
        assert r.status_code == 200
        q = r.json()
        assert q["qr_payload"].startswith(f"QH|{booking_ctx['id']}|")
        assert len(q["qr_code"]) == 16
        assert q["rotated_every"] == 180

    def test_handoff_wrong_code_rejected(self, api_client, booking_ctx):
        r = api_client.post(f"{BASE_URL}/api/bookings/{booking_ctx['id']}/handoff",
                            json={"qr_code": "WRONGCODE123"},
                            headers=booking_ctx["headers"])
        assert r.status_code == 400

    def test_handoff_correct_completes(self, api_client, booking_ctx):
        q = api_client.get(f"{BASE_URL}/api/bookings/{booking_ctx['id']}/qr",
                           headers=booking_ctx["headers"]).json()
        r = api_client.post(f"{BASE_URL}/api/bookings/{booking_ctx['id']}/handoff",
                            json={"qr_code": q["qr_payload"]},
                            headers=booking_ctx["headers"])
        assert r.status_code == 200
        data = r.json()
        assert data["success"] is True
        assert data["booking"]["status"] == "completed"

    def test_review_out_of_range_rejected(self, api_client, booking_ctx):
        r = api_client.post(f"{BASE_URL}/api/bookings/{booking_ctx['id']}/review",
                            json={"rating": 6, "review": "bad"},
                            headers=booking_ctx["headers"])
        assert r.status_code == 400

    def test_review_valid_with_tip(self, api_client, booking_ctx):
        before = api_client.get(f"{BASE_URL}/api/wallet",
                                headers=booking_ctx["headers"]).json()["balance"]
        r = api_client.post(f"{BASE_URL}/api/bookings/{booking_ctx['id']}/review",
                            json={"rating": 5, "review": "Great!", "tip_amount": 50},
                            headers=booking_ctx["headers"])
        assert r.status_code == 200
        assert r.json()["rating"] == 5
        after = api_client.get(f"{BASE_URL}/api/wallet",
                               headers=booking_ctx["headers"]).json()["balance"]
        assert before - after == 50

    def test_list_bookings_completed_filter(self, api_client, booking_ctx):
        r = api_client.get(f"{BASE_URL}/api/bookings?status=completed",
                           headers=booking_ctx["headers"])
        assert r.status_code == 200
        ids = [b["id"] for b in r.json()]
        assert booking_ctx["id"] in ids


# =============================
# Chat
# =============================
class TestChat:
    def test_send_and_auto_reply(self, api_client, funded_user):
        hdr = {"Authorization": f"Bearer {funded_user['token']}",
               "Content-Type": "application/json"}
        # Create a fresh booking for chat
        payload = {
            "stander_id": "s_priya", "destination_name": "Trishna",
            "destination_address": "Mumbai", "destination_lat": 18.92,
            "destination_lng": 72.83, "category": "restaurant",
            "duration_minutes": 30, "instructions": "",
            "prompt_people_thresholds": [10, 5, 1],
        }
        bid = api_client.post(f"{BASE_URL}/api/bookings", json=payload,
                              headers=hdr).json()["id"]
        r = api_client.post(f"{BASE_URL}/api/bookings/{bid}/messages",
                            json={"text": "hello"}, headers=hdr)
        assert r.status_code == 200
        assert r.json()["sender"] == "user"
        # Wait for async reply (~1.8s)
        time.sleep(3)
        msgs = api_client.get(f"{BASE_URL}/api/bookings/{bid}/messages",
                              headers=hdr).json()
        assert any(m["sender"] == "stander" for m in msgs)


# =============================
# Notifications
# =============================
class TestNotifications:
    def test_unread_count(self, api_client, auth_headers):
        r = api_client.get(f"{BASE_URL}/api/notifications/unread-count",
                           headers=auth_headers)
        assert r.status_code == 200
        assert "count" in r.json()

    def test_mark_all_read(self, api_client, auth_headers):
        r = api_client.post(f"{BASE_URL}/api/notifications/mark-all-read",
                            headers=auth_headers)
        assert r.status_code == 200
        assert r.json()["success"] is True
        c = api_client.get(f"{BASE_URL}/api/notifications/unread-count",
                           headers=auth_headers).json()["count"]
        assert c == 0


# =============================
# Disputes
# =============================
class TestDisputes:
    def test_create_list_get_dispute(self, api_client, auth_headers):
        r = api_client.post(f"{BASE_URL}/api/disputes",
                            json={"subject": "TEST_subject",
                                  "description": "TEST_issue"},
                            headers=auth_headers)
        assert r.status_code == 200
        d = r.json()
        assert d["status"] == "open"
        assert "_id" not in d
        did = d["id"]

        lst = api_client.get(f"{BASE_URL}/api/disputes", headers=auth_headers).json()
        assert any(x["id"] == did for x in lst)

        one = api_client.get(f"{BASE_URL}/api/disputes/{did}",
                             headers=auth_headers).json()
        assert one["id"] == did
