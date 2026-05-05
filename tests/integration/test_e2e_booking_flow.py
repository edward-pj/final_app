"""End-to-end: user books → driver sees offer → accept → checkin → proof →
end-of-queue proof → handoff via rotating QR → settlement.

This is the integration the merge was built to support.
"""
import pytest

pytestmark = pytest.mark.asyncio


async def test_booking_flows_into_driver_offers_and_settles(http, funded_user, kyc_worker):
    user_headers, worker_headers = funded_user, kyc_worker

    # 1) User picks a stander + creates booking
    standers = (await http.get("/api/user/standers/nearby?lat=12.9716&lng=77.5946",
                               headers=user_headers)).json()
    assert len(standers) >= 1
    sid = standers[0]["id"]

    booking = (await http.post("/api/user/bookings", headers=user_headers, json={
        "stander_id": sid,
        "destination_name": "Test Venue",
        "destination_address": "Somewhere",
        "destination_lat": 12.9716, "destination_lng": 77.5946,
        "category": "restaurant", "duration_minutes": 30,
        "instructions": "", "prompt_people_thresholds": [10, 5, 1],
    })).json()
    booking_id = booking["id"]
    assert booking["status"] == "dispatched"
    assert booking["locked_amount"] == 30 * 5 + int(30 * 5 * 0.2)  # 150 + 30

    # 2) Wallet shows funds locked (>=, since prior tests in this DB may also hold locks)
    w = (await http.get("/api/user/wallet", headers=user_headers)).json()
    assert w["locked"] >= booking["locked_amount"]
    assert w["available"] == w["balance"] - w["locked"]

    # 3) Worker goes online → sees the booking as a task offer
    await http.post("/api/driver/presence", headers=worker_headers,
                    json={"online": True, "lat": 12.9716, "lon": 77.5946})
    offers = (await http.get("/api/driver/offers?lat=12.9716&lon=77.5946",
                             headers=worker_headers)).json()["offers"]
    mirrored = [t for t in offers if t.get("booking_id") == booking_id]
    assert len(mirrored) == 1, "User booking must be mirrored into driver offers"
    task_id = mirrored[0]["id"]

    # 4) Worker accepts → booking flips to 'arrived' on user side
    r = await http.post("/api/driver/offers/accept", headers=worker_headers,
                        json={"task_id": task_id})
    assert r.status_code == 200
    b_after = (await http.get(f"/api/user/bookings/{booking_id}", headers=user_headers)).json()
    assert b_after["status"] == "arrived"
    assert b_after["stander_principal_id"] is not None

    # 5) Worker checks in (within geofence)
    r = await http.post("/api/driver/tasks/checkin", headers=worker_headers, json={
        "task_id": task_id, "lat": 12.9716, "lon": 77.5946,
    })
    assert r.status_code == 200, r.text

    # 6) Worker submits end-of-queue proof
    r = await http.post("/api/driver/tasks/proof", headers=worker_headers, json={
        "task_id": task_id, "photo_base64": "z" * 800,
        "lat": 12.9716, "lon": 77.5946, "kind": "end_of_queue",
    })
    # proof can occasionally fail liveness (~4%); retry once if so
    if r.status_code != 200:
        r = await http.post("/api/driver/tasks/proof", headers=worker_headers, json={
            "task_id": task_id, "photo_base64": "alt-photo-" + ("z" * 800),
            "lat": 12.9716, "lon": 77.5946, "kind": "end_of_queue",
        })
    assert r.status_code == 200, r.text

    # User booking should now be handoff_ready
    b = (await http.get(f"/api/user/bookings/{booking_id}", headers=user_headers)).json()
    assert b["status"] == "handoff_ready"

    # 7) User fetches rotating QR → worker scans it
    qr = (await http.get(f"/api/user/bookings/{booking_id}/qr", headers=user_headers)).json()
    r = await http.post("/api/driver/tasks/handoff", headers=worker_headers, json={
        "task_id": task_id, "qr_payload": qr["qr_payload"],
    })
    assert r.status_code == 200, r.text
    earning = r.json()["earning"]
    assert earning["net_amount"] > 0


async def test_invalid_qr_rejected(http, funded_user, kyc_worker):
    user_headers, worker_headers = funded_user, kyc_worker
    standers = (await http.get("/api/user/standers/nearby?lat=12.9716&lng=77.5946",
                               headers=user_headers)).json()
    booking = (await http.post("/api/user/bookings", headers=user_headers, json={
        "stander_id": standers[0]["id"],
        "destination_name": "X", "destination_address": "Y",
        "destination_lat": 12.97, "destination_lng": 77.59,
        "category": "restaurant", "duration_minutes": 30,
    })).json()
    # Direct user-side handoff with bad code
    r = await http.post(f"/api/user/bookings/{booking['id']}/handoff",
                        headers=user_headers, json={"qr_code": "WRONG-CODE"})
    assert r.status_code == 400


async def test_extension_locks_more_funds(http, funded_user):
    standers = (await http.get("/api/user/standers/nearby?lat=12.9716&lng=77.5946",
                               headers=funded_user)).json()
    b = (await http.post("/api/user/bookings", headers=funded_user, json={
        "stander_id": standers[0]["id"],
        "destination_name": "X", "destination_address": "Y",
        "destination_lat": 12.97, "destination_lng": 77.59,
        "category": "restaurant", "duration_minutes": 30,
    })).json()
    before = b["locked_amount"]
    r = await http.post(f"/api/user/bookings/{b['id']}/extend",
                        headers=funded_user, json={"extra_minutes": 30})
    assert r.status_code == 200
    assert r.json()["locked_amount"] == before + 30 * 5
