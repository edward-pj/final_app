"""Pytest fixtures for integration tests.

Spins up the unified backend in-process via httpx ASGITransport so we don't
need a running uvicorn. Each test session gets its own DB_NAME so tests
don't pollute the dev database.
"""
import os
import sys
import uuid
import pytest
import pytest_asyncio
import httpx
from pathlib import Path

# Make backend importable
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

# Isolated DB per test session
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ["DB_NAME"] = f"neav_test_{uuid.uuid4().hex[:8]}"
os.environ.setdefault("JWT_SECRET", "test-secret")
os.environ.setdefault("MOCK_OTP", "123456")


@pytest_asyncio.fixture(scope="session")
async def app():
    from app.main import app as fastapi_app
    from app.db import ensure_indexes, client as get_client

    await ensure_indexes()
    yield fastapi_app
    # Drop test DB
    await get_client().drop_database(os.environ["DB_NAME"])


@pytest_asyncio.fixture
async def http(app):
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest_asyncio.fixture
async def user_token(http):
    r = await http.post("/api/auth/verify-otp", json={
        "phone": "9000000001", "country_code": "+91",
        "otp": "123456", "role": "user", "accepted_terms": True,
    })
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest_asyncio.fixture
async def worker_token(http):
    r = await http.post("/api/auth/verify-otp", json={
        "phone": "9000000002", "country_code": "+91",
        "otp": "123456", "role": "worker", "accepted_terms": True,
    })
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest_asyncio.fixture
async def user_headers(user_token):
    return {"Authorization": f"Bearer {user_token}"}


@pytest_asyncio.fixture
async def worker_headers(worker_token):
    return {"Authorization": f"Bearer {worker_token}"}


@pytest_asyncio.fixture
async def funded_user(http, user_headers):
    """Top up enough for booking + extension headroom."""
    r = await http.post("/api/user/wallet/topup",
                        json={"amount": 5000, "method": "card"},
                        headers=user_headers)
    assert r.status_code == 200, r.text
    return user_headers


@pytest_asyncio.fixture
async def kyc_worker(http, worker_headers):
    """Approve KYC so worker can go online + see offers."""
    r = await http.post("/api/driver/kyc/submit",
                        json={"full_name": "Test Worker",
                              "id_doc_base64": "x" * 250,
                              "selfie_base64": "y" * 250},
                        headers=worker_headers)
    assert r.status_code == 200, r.text
    return worker_headers
