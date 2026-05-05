"""Unified auth: principals collection + JWT. Both apps share this."""
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
import logging

from ..db import db
from ..helpers import new_id, now_utc, iso, clean_doc
from ..security import issue_token, current_principal
from ..settings import MOCK_OTP

router = APIRouter(prefix="/api/auth", tags=["auth"])
log = logging.getLogger("auth")


class SendOTPRequest(BaseModel):
    phone: str
    country_code: str = "+91"


class VerifyOTPRequest(BaseModel):
    phone: str
    country_code: str = "+91"
    otp: str
    role: str = "user"  # 'user' | 'worker' — adds this role to the principal
    accepted_terms: bool = True


class ProfileUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None


def _new_user_profile() -> dict:
    return {
        "name": "",
        "email": "",
        "wallet_balance": 0.0,
        "wallet_locked": 0.0,
        "has_payment_method": False,
    }


def _new_worker_profile() -> dict:
    return {
        "full_name": None,
        "kyc_status": "pending",
        "bank_linked": False,
        "bank_last4": None,
        "online": False,
        "last_lat": None,
        "last_lon": None,
        "wallet_pending": 0.0,
        "wallet_available": 0.0,
        "proof_fail_count": 0,
        "suspended_until": None,
    }


@router.post("/send-otp")
async def send_otp(body: SendOTPRequest):
    full_phone = f"{body.country_code}{body.phone}"
    log.info(f"[MOCK OTP] {full_phone} -> {MOCK_OTP}")
    await db.otp_log.insert_one({
        "id": new_id(), "phone": full_phone, "code": MOCK_OTP, "at": iso(now_utc())
    })
    return {"success": True, "ok": True, "message": f"OTP sent to {full_phone}",
            "dev_code": MOCK_OTP, "hint_dev": f"Use {MOCK_OTP} for testing"}


@router.post("/verify-otp")
async def verify_otp(body: VerifyOTPRequest):
    if body.otp != MOCK_OTP and not (body.otp.isdigit() and len(body.otp) == 6):
        raise HTTPException(400, "Invalid OTP")
    if not body.accepted_terms:
        raise HTTPException(400, "Terms must be accepted")
    if body.role not in ("user", "worker"):
        raise HTTPException(400, "role must be 'user' or 'worker'")

    full_phone = f"{body.country_code}{body.phone}"
    p = await db.principals.find_one({"phone": full_phone}, {"_id": 0})
    is_new = False

    if not p:
        is_new = True
        p = {
            "id": new_id(),
            "phone": full_phone,
            "country_code": body.country_code,
            "roles": [body.role],
            "profile_user": _new_user_profile() if body.role == "user" else None,
            "profile_worker": _new_worker_profile() if body.role == "worker" else None,
            "created_at": iso(now_utc()),
            "accepted_terms_at": iso(now_utc()),
        }
        await db.principals.insert_one(p)
    else:
        # Add role if not present
        roles: List[str] = list(p.get("roles") or [])
        updates: dict = {}
        if body.role not in roles:
            roles.append(body.role)
            updates["roles"] = roles
        if body.role == "user" and not p.get("profile_user"):
            updates["profile_user"] = _new_user_profile()
        if body.role == "worker" and not p.get("profile_worker"):
            updates["profile_worker"] = _new_worker_profile()
        if updates:
            await db.principals.update_one({"id": p["id"]}, {"$set": updates})
            p.update(updates)

    token = issue_token(p["id"], full_phone, p["roles"])
    return {"token": token, "user": clean_doc(p), "principal": clean_doc(p), "is_new": is_new}


@router.get("/me")
async def me(p: dict = Depends(current_principal)):
    return p


@router.patch("/me")
async def update_me(body: ProfileUpdate, p: dict = Depends(current_principal)):
    updates = {f"profile_user.{k}": v for k, v in body.dict().items() if v is not None}
    if updates:
        await db.principals.update_one({"id": p["id"]}, {"$set": updates})
    fresh = await db.principals.find_one({"id": p["id"]}, {"_id": 0})
    return fresh
