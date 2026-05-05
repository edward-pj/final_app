import os
import pytest
import requests

BASE_URL = "https://stand-by-worker-hub.preview.emergentagent.com"


@pytest.fixture(scope="session")
def base_url():
    return BASE_URL


@pytest.fixture(scope="session")
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def auth_token(api_client):
    phone = "+15551230000"
    r = api_client.post(f"{BASE_URL}/api/auth/otp/request", json={"phone": phone})
    assert r.status_code == 200, r.text
    r = api_client.post(f"{BASE_URL}/api/auth/otp/verify", json={"phone": phone, "code": "123456"})
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest.fixture(scope="session")
def auth_headers(auth_token):
    return {"Authorization": f"Bearer {auth_token}", "Content-Type": "application/json"}


@pytest.fixture(scope="session")
def kyc_worker(api_client, auth_headers):
    # Large base64 payloads
    big = "A" * 800
    payload = {
        "full_name": "TEST Worker",
        "id_doc_base64": "data:image/png;base64," + big,
        "selfie_base64": "data:image/png;base64," + big,
        "bank_last4": "4242",
    }
    r = api_client.post(
        f"{BASE_URL}/api/kyc/submit", json=payload, headers=auth_headers
    )
    assert r.status_code == 200, r.text
    return r.json()["worker"]
