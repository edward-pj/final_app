"""Auth + principals must be unified — same phone can hold both roles."""
import pytest

pytestmark = pytest.mark.asyncio


async def test_send_otp_returns_dev_code(http):
    r = await http.post("/api/auth/send-otp",
                        json={"phone": "9111111111", "country_code": "+91"})
    assert r.status_code == 200
    assert r.json()["dev_code"] == "123456"


async def test_invalid_otp_rejected(http):
    r = await http.post("/api/auth/verify-otp", json={
        "phone": "9111111112", "country_code": "+91",
        "otp": "000", "role": "user", "accepted_terms": True,
    })
    assert r.status_code == 400


async def test_terms_required(http):
    r = await http.post("/api/auth/verify-otp", json={
        "phone": "9111111113", "country_code": "+91",
        "otp": "123456", "role": "user", "accepted_terms": False,
    })
    assert r.status_code == 400


async def test_dual_role_principal_is_one_record(http):
    """Same phone signing in as user then as worker = single principal w/ both roles."""
    phone = {"phone": "9111111114", "country_code": "+91", "otp": "123456", "accepted_terms": True}

    r1 = await http.post("/api/auth/verify-otp", json={**phone, "role": "user"})
    assert r1.status_code == 200
    p1 = r1.json()["principal"]
    assert "user" in p1["roles"]

    r2 = await http.post("/api/auth/verify-otp", json={**phone, "role": "worker"})
    assert r2.status_code == 200
    p2 = r2.json()["principal"]
    assert p1["id"] == p2["id"], "same phone must yield same principal id"
    assert set(p2["roles"]) == {"user", "worker"}


async def test_role_guard_blocks_cross_app_access(http, user_headers):
    """A user-only token cannot hit driver endpoints."""
    r = await http.get("/api/driver/earnings/summary", headers=user_headers)
    assert r.status_code == 403


async def test_health(http):
    r = await http.get("/api/health")
    assert r.status_code == 200
    assert r.json()["ok"] is True
