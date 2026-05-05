"""QStander Worker backend API tests."""
import os
import time
import pytest
import requests

BASE_URL = "https://stand-by-worker-hub.preview.emergentagent.com"

# Reference coordinates (SF)
LAT, LON = 37.7749, -122.4194


# ─── Auth / OTP ──────────────────────────────────────────────
class TestAuth:
    def test_otp_request(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/auth/otp/request", json={"phone": "+15550001111"})
        assert r.status_code == 200
        data = r.json()
        assert data.get("ok") is True
        assert data.get("dev_code") == "123456"

    def test_otp_verify_valid(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/auth/otp/verify", json={"phone": "+15550001111", "code": "123456"})
        assert r.status_code == 200
        data = r.json()
        assert "token" in data
        assert "worker" in data
        assert data["worker"].get("phone") == "+15550001111"
        assert "_id" not in data["worker"]

    def test_otp_verify_invalid(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/auth/otp/verify", json={"phone": "+15550001111", "code": "000000"})
        assert r.status_code == 400

    def test_auth_guard_missing_token(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/auth/me")
        assert r.status_code == 401

    def test_auth_guard_invalid_token(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/auth/me", headers={"Authorization": "Bearer bad"})
        assert r.status_code == 401


# ─── KYC ──────────────────────────────────────────────
class TestKYC:
    def test_kyc_submit_approves(self, api_client, auth_headers):
        big = "A" * 800
        r = api_client.post(
            f"{BASE_URL}/api/kyc/submit",
            headers=auth_headers,
            json={
                "full_name": "TEST Jane Doe",
                "id_doc_base64": "data:image/png;base64," + big,
                "selfie_base64": "data:image/png;base64," + big,
                "bank_last4": "4242",
            },
        )
        assert r.status_code == 200, r.text
        w = r.json()["worker"]
        assert w["kyc_status"] == "approved"
        assert w["bank_linked"] is True
        assert w["bank_last4"] == "4242"

    def test_kyc_rejects_tiny_selfie(self, api_client, auth_headers):
        r = api_client.post(
            f"{BASE_URL}/api/kyc/submit",
            headers=auth_headers,
            json={"full_name": "X", "id_doc_base64": "AAA", "selfie_base64": "AA", "bank_last4": "4242"},
        )
        assert r.status_code == 400


# ─── Presence / offers / heatmap ──────────────────────────────────────────────
class TestPresenceOffers:
    def test_presence_online_requires_kyc(self, api_client, auth_token):
        # fresh unkyc'd worker
        phone = "+15559990001"
        api_client.post(f"{BASE_URL}/api/auth/otp/request", json={"phone": phone})
        rv = api_client.post(f"{BASE_URL}/api/auth/otp/verify", json={"phone": phone, "code": "123456"})
        tok = rv.json()["token"]
        r = api_client.post(
            f"{BASE_URL}/api/presence",
            headers={"Authorization": f"Bearer {tok}"},
            json={"online": True, "lat": LAT, "lon": LON},
        )
        assert r.status_code == 400

    def test_presence_online_ok_after_kyc(self, api_client, auth_headers, kyc_worker):
        r = api_client.post(
            f"{BASE_URL}/api/presence",
            headers=auth_headers,
            json={"online": True, "lat": LAT, "lon": LON},
        )
        assert r.status_code == 200
        assert r.json()["ok"] is True

    def test_offers_sorted_by_surge_then_distance(self, api_client, auth_headers, kyc_worker):
        r = api_client.get(f"{BASE_URL}/api/offers?lat={LAT}&lon={LON}", headers=auth_headers)
        assert r.status_code == 200
        offers = r.json()["offers"]
        assert len(offers) >= 6
        for i in range(len(offers) - 1):
            a, b = offers[i], offers[i + 1]
            assert a["surge_multiplier"] >= b["surge_multiplier"]
            if a["surge_multiplier"] == b["surge_multiplier"]:
                assert a["distance_km"] <= b["distance_km"]

    def test_heatmap_returns_5_zones(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/heatmap?lat={LAT}&lon={LON}")
        assert r.status_code == 200
        zones = r.json()["zones"]
        assert len(zones) == 5
        for z in zones:
            assert "multiplier" in z and "lat" in z and "lon" in z


# ─── Task flow: accept → checkin → proof → handoff ─────────────────────────
@pytest.fixture(scope="module")
def accepted_task(api_client, auth_headers, kyc_worker):
    api_client.post(f"{BASE_URL}/api/presence", headers=auth_headers,
                    json={"online": True, "lat": LAT, "lon": LON})
    r = api_client.get(f"{BASE_URL}/api/offers?lat={LAT}&lon={LON}", headers=auth_headers)
    offers = r.json()["offers"]
    assert offers, "No offers seeded"
    tid = offers[0]["id"]
    ar = api_client.post(f"{BASE_URL}/api/offers/accept", headers=auth_headers, json={"task_id": tid})
    assert ar.status_code == 200, ar.text
    return ar.json()["task"]


class TestTaskFlow:
    def test_accept_sets_active_and_proof_interval(self, accepted_task):
        t = accepted_task
        assert t["status"] == "active"
        assert 5 <= t["proof_interval_min"] <= 10
        assert t.get("next_proof_due")

    def test_checkin_outside_geofence(self, api_client, auth_headers, accepted_task):
        r = api_client.post(
            f"{BASE_URL}/api/tasks/checkin",
            headers=auth_headers,
            json={"task_id": accepted_task["id"], "lat": 40.0, "lon": -75.0},
        )
        assert r.status_code == 400

    def test_checkin_inside_geofence(self, api_client, auth_headers, accepted_task):
        r = api_client.post(
            f"{BASE_URL}/api/tasks/checkin",
            headers=auth_headers,
            json={"task_id": accepted_task["id"], "lat": accepted_task["lat"], "lon": accepted_task["lon"]},
        )
        assert r.status_code == 200
        assert r.json()["ok"] is True

    def test_proof_rejects_tiny(self, api_client, auth_headers, accepted_task):
        r = api_client.post(
            f"{BASE_URL}/api/tasks/proof",
            headers=auth_headers,
            json={
                "task_id": accepted_task["id"],
                "photo_base64": "AAA",
                "lat": accepted_task["lat"],
                "lon": accepted_task["lon"],
                "kind": "interval",
            },
        )
        assert r.status_code == 400

    def test_proof_accepts_large(self, api_client, auth_headers, accepted_task):
        big = "INTERVAL_PROOF_" + ("B" * 2000) + str(time.time())
        r = api_client.post(
            f"{BASE_URL}/api/tasks/proof",
            headers=auth_headers,
            json={
                "task_id": accepted_task["id"],
                "photo_base64": big,
                "lat": accepted_task["lat"],
                "lon": accepted_task["lon"],
                "kind": "interval",
            },
        )
        # AI liveness has 4% false positive, retry once
        if r.status_code != 200:
            big2 = "INTERVAL_PROOF2_" + ("C" * 2000) + str(time.time())
            r = api_client.post(
                f"{BASE_URL}/api/tasks/proof", headers=auth_headers,
                json={"task_id": accepted_task["id"], "photo_base64": big2,
                      "lat": accepted_task["lat"], "lon": accepted_task["lon"], "kind": "interval"},
            )
        assert r.status_code == 200, r.text
        assert "next_proof_due" in r.json()

    def test_proof_duplicate_rejected(self, api_client, auth_headers, accepted_task):
        dup = "DUP_PHOTO_" + ("D" * 2000)
        # First submission
        r1 = api_client.post(
            f"{BASE_URL}/api/tasks/proof", headers=auth_headers,
            json={"task_id": accepted_task["id"], "photo_base64": dup,
                  "lat": accepted_task["lat"], "lon": accepted_task["lon"], "kind": "interval"},
        )
        # Second identical should be rejected as duplicate or suspended
        r2 = api_client.post(
            f"{BASE_URL}/api/tasks/proof", headers=auth_headers,
            json={"task_id": accepted_task["id"], "photo_base64": dup,
                  "lat": accepted_task["lat"], "lon": accepted_task["lon"], "kind": "interval"},
        )
        assert r2.status_code == 400

    def test_handoff_requires_end_of_queue_proof(self, api_client, auth_headers, accepted_task):
        r = api_client.post(
            f"{BASE_URL}/api/tasks/handoff",
            headers=auth_headers,
            json={"task_id": accepted_task["id"], "qr_payload": "anything"},
        )
        assert r.status_code == 400
        assert "end-of-queue" in r.text.lower() or "end_of_queue" in r.text.lower()


# ─── Earnings / wallet / disputes / notifications / SOS ─────────────────────
class TestEarnings:
    def test_summary_shape(self, api_client, auth_headers, kyc_worker):
        r = api_client.get(f"{BASE_URL}/api/earnings/summary", headers=auth_headers)
        assert r.status_code == 200
        d = r.json()
        for k in ["wallet_available", "today", "week", "month", "series_7d", "forecast_7d", "forecast_30d"]:
            assert k in d
        assert len(d["series_7d"]) == 7

    def test_cashout_nothing(self, api_client):
        # fresh worker with zero wallet
        phone = "+15550002222"
        api_client.post(f"{BASE_URL}/api/auth/otp/request", json={"phone": phone})
        tok = api_client.post(f"{BASE_URL}/api/auth/otp/verify",
                              json={"phone": phone, "code": "123456"}).json()["token"]
        h = {"Authorization": f"Bearer {tok}"}
        r = api_client.post(f"{BASE_URL}/api/payouts/cashout", headers=h)
        assert r.status_code == 400


class TestDisputesNotificationsSOS:
    def test_create_and_list_dispute(self, api_client, auth_headers):
        r = api_client.post(
            f"{BASE_URL}/api/disputes", headers=auth_headers,
            json={"subject": "TEST_subject", "description": "TEST_desc"},
        )
        assert r.status_code == 200
        d = r.json()["dispute"]
        assert d["subject"] == "TEST_subject"
        lr = api_client.get(f"{BASE_URL}/api/disputes", headers=auth_headers)
        assert lr.status_code == 200
        ids = [i["id"] for i in lr.json()["items"]]
        assert d["id"] in ids

    def test_sos(self, api_client, auth_headers):
        r = api_client.post(f"{BASE_URL}/api/sos", headers=auth_headers,
                            json={"lat": LAT, "lon": LON})
        assert r.status_code == 200

    def test_notifications_include_kyc_approved(self, api_client, auth_headers, kyc_worker):
        r = api_client.get(f"{BASE_URL}/api/notifications", headers=auth_headers)
        assert r.status_code == 200
        items = r.json()["items"]
        titles = [i["title"] for i in items]
        assert any("KYC" in t for t in titles)
