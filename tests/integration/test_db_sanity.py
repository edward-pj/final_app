"""Sanity: shared DB connection + tenant isolation, no leaks across users."""
import pytest

pytestmark = pytest.mark.asyncio


async def test_health_pings_mongo(http):
    r = await http.get("/api/health")
    assert r.status_code == 200
    assert r.json()["ok"] is True


async def test_user_cannot_see_other_users_bookings(http, funded_user):
    standers = (await http.get("/api/user/standers/nearby?lat=12.97&lng=77.59",
                               headers=funded_user)).json()
    b = (await http.post("/api/user/bookings", headers=funded_user, json={
        "stander_id": standers[0]["id"],
        "destination_name": "X", "destination_address": "Y",
        "destination_lat": 12.97, "destination_lng": 77.59,
        "category": "restaurant", "duration_minutes": 30,
    })).json()

    rb = await http.post("/api/auth/verify-otp", json={
        "phone": "9000099999", "country_code": "+91",
        "otp": "123456", "role": "user", "accepted_terms": True,
    })
    other_headers = {"Authorization": f"Bearer {rb.json()['token']}"}
    r = await http.get(f"/api/user/bookings/{b['id']}", headers=other_headers)
    assert r.status_code == 404


async def test_principals_collection_has_unique_phone_index(http):
    """The proxied db must surface motor's index_information without loop errors."""
    from app.db import db
    indexes = await db.principals.index_information()
    found = any(spec.get("unique") and ("phone", 1) in spec.get("key", [])
                for spec in indexes.values())
    assert found, f"unique index on phone missing: {indexes}"
