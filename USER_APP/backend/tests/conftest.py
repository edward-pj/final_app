import os
import pytest
import requests
from pathlib import Path
from dotenv import load_dotenv

# Load frontend env for public URL
load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")

BASE_URL = (
    os.environ.get("EXPO_BACKEND_URL")
    or os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or "http://localhost:8001"
).rstrip("/")


@pytest.fixture(scope="session")
def base_url():
    return BASE_URL


@pytest.fixture(scope="session")
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _random_phone():
    import random
    return "9" + "".join([str(random.randint(0, 9)) for _ in range(9)])


@pytest.fixture(scope="session")
def auth_user(api_client):
    """Register a fresh user via OTP mock and return token + user."""
    phone = _random_phone()
    r = api_client.post(f"{BASE_URL}/api/auth/send-otp",
                        json={"phone": phone, "country_code": "+91"})
    assert r.status_code == 200, r.text
    r = api_client.post(f"{BASE_URL}/api/auth/verify-otp",
                        json={"phone": phone, "country_code": "+91",
                              "otp": "123456", "accepted_terms": True})
    assert r.status_code == 200, r.text
    data = r.json()
    assert "token" in data and "user" in data
    return {"token": data["token"], "user": data["user"], "is_new": data["is_new"], "phone": phone}


@pytest.fixture(scope="session")
def auth_headers(auth_user):
    return {"Authorization": f"Bearer {auth_user['token']}",
            "Content-Type": "application/json"}


@pytest.fixture(scope="session")
def funded_user(api_client, auth_user, auth_headers):
    """Same user as auth_user but with wallet topped up ₹2000."""
    r = api_client.post(f"{BASE_URL}/api/wallet/topup",
                        json={"amount": 2000, "method": "card"},
                        headers=auth_headers)
    assert r.status_code == 200, r.text
    return auth_user


def no_object_id(obj):
    """Recursively verify no '_id' key exists in any dict."""
    if isinstance(obj, dict):
        if "_id" in obj:
            return False
        return all(no_object_id(v) for v in obj.values())
    if isinstance(obj, list):
        return all(no_object_id(v) for v in obj)
    return True
