"""Realtime dispatch: targeted booking → only the chosen driver sees & can accept it.

Note: we don't open a real WS in tests (httpx ASGITransport doesn't support WS).
We assert the data-plane behavior — assignment, filtering, 403 on cross-accept —
which is what the WS push depends on. The WS push itself is exercised manually
via the running app + /api/realtime/stats endpoint.
"""
import pytest

pytestmark = pytest.mark.asyncio


async def test_drivers_live_filters_to_online_workers_only(http, kyc_worker, funded_user):
    me = (await http.get("/api/auth/me", headers=kyc_worker)).json()
    my_id = me["id"]

    # Force offline first to normalize
    await http.post("/api/driver/presence", headers=kyc_worker, json={"online": False})
    live = (await http.get("/api/user/drivers/live?include_seed=false",
                           headers=funded_user)).json()
    assert my_id not in {d["id"] for d in live}, "offline worker must not appear"

    # Online → must appear
    await http.post("/api/driver/presence", headers=kyc_worker,
                    json={"online": True, "lat": 12.97, "lon": 77.59})
    live = (await http.get("/api/user/drivers/live?include_seed=false",
                           headers=funded_user)).json()
    assert my_id in {d["id"] for d in live}, "online worker must appear in live list"

    # Offline → must disappear
    await http.post("/api/driver/presence", headers=kyc_worker, json={"online": False})
    live = (await http.get("/api/user/drivers/live?include_seed=false",
                           headers=funded_user)).json()
    assert my_id not in {d["id"] for d in live}, "offline worker must vanish from live list"


async def test_targeted_booking_assigns_only_to_chosen_driver(http, kyc_worker, funded_user):
    # Two workers, both online + KYC'd
    r2 = await http.post("/api/auth/verify-otp", json={
        "phone": "9000000077", "country_code": "+91",
        "otp": "123456", "role": "worker", "accepted_terms": True,
    })
    other_headers = {"Authorization": f"Bearer {r2.json()['token']}"}
    await http.post("/api/driver/kyc/submit",
                    json={"full_name": "Other", "id_doc_base64": "x" * 250,
                          "selfie_base64": "y" * 250},
                    headers=other_headers)
    await http.post("/api/driver/presence", headers=kyc_worker,
                    json={"online": True, "lat": 12.97, "lon": 77.59})
    await http.post("/api/driver/presence", headers=other_headers,
                    json={"online": True, "lat": 12.97, "lon": 77.59})

    # Pick the kyc_worker as the dispatch target
    me = (await http.get("/api/auth/me", headers=kyc_worker)).json()
    target_id = me["id"]

    booking = (await http.post("/api/user/bookings", headers=funded_user, json={
        "stander_id": "ignored",
        "driver_principal_id": target_id,
        "destination_name": "Targeted Venue",
        "destination_address": "X", "destination_lat": 12.97, "destination_lng": 77.59,
        "category": "restaurant", "duration_minutes": 30,
    })).json()
    assert booking.get("id"), booking

    # The chosen driver sees the offer
    mine = (await http.get("/api/driver/offers?lat=12.97&lon=77.59",
                           headers=kyc_worker)).json()["offers"]
    assert any(t.get("booking_id") == booking["id"] for t in mine), \
        "targeted driver must see the dispatched offer"

    # The other driver does NOT see this assigned offer
    theirs = (await http.get("/api/driver/offers?lat=12.97&lon=77.59",
                             headers=other_headers)).json()["offers"]
    matching = [t for t in theirs if t.get("booking_id") == booking["id"]]
    assert len(matching) == 0, "non-targeted driver must NOT see the assigned offer"

    # And they can't accept it even if they had the id
    target_task = next(t for t in mine if t.get("booking_id") == booking["id"])
    r = await http.post("/api/driver/offers/accept", headers=other_headers,
                        json={"task_id": target_task["id"]})
    assert r.status_code == 403


async def test_unavailable_driver_id_rejects_booking(http, funded_user):
    r = await http.post("/api/user/bookings", headers=funded_user, json={
        "stander_id": "ignored",
        "driver_principal_id": "no-such-driver",
        "destination_name": "X", "destination_address": "Y",
        "destination_lat": 12.97, "destination_lng": 77.59,
        "category": "restaurant", "duration_minutes": 30,
    })
    assert r.status_code == 409
    assert "no longer available" in r.json()["detail"].lower()
