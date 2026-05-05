from datetime import timedelta
from typing import Optional
import jwt
from fastapi import Header, HTTPException, Depends

from .settings import JWT_SECRET, JWT_ALGO, JWT_TTL_DAYS
from .db import db
from .helpers import now_utc, iso


def issue_token(principal_id: str, phone: str, roles: list[str]) -> str:
    payload = {
        "sub": principal_id,
        "phone": phone,
        "roles": roles,
        "iat": now_utc(),
        "exp": now_utc() + timedelta(days=JWT_TTL_DAYS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)


async def current_principal(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Missing bearer token")
    token = authorization.split(" ", 1)[1]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid token")
    p = await db.principals.find_one({"id": payload["sub"]}, {"_id": 0})
    if not p:
        raise HTTPException(401, "Principal not found")
    return p


def require_role(role: str):
    async def _dep(p: dict = Depends(current_principal)):
        if role not in p.get("roles", []):
            raise HTTPException(403, f"Missing role: {role}")
        if role == "worker":
            prof = p.get("profile_worker") or {}
            if prof.get("suspended_until") and prof["suspended_until"] > iso(now_utc()):
                raise HTTPException(403, f"Account suspended until {prof['suspended_until']}")
        return p

    return _dep
