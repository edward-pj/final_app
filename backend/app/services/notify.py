"""Unified notification + audit services. Addressed by principal_id."""
from typing import Optional
from ..db import db
from ..helpers import new_id, now_utc, iso


async def push(principal_id: str, title: str, body: str, kind: str = "info",
               booking_id: Optional[str] = None, photo_url: Optional[str] = None):
    await db.notifications.insert_one({
        "id": new_id(),
        "principal_id": principal_id,
        "title": title,
        "body": body,
        "kind": kind,
        "booking_id": booking_id,
        "photo_url": photo_url,
        "read": False,
        "created_at": iso(now_utc()),
    })


async def audit(event: str, principal_id: str, meta: dict):
    await db.audit_log.insert_one({
        "id": new_id(),
        "event": event,
        "principal_id": principal_id,
        "meta": meta,
        "created_at": iso(now_utc()),
    })


async def add_timeline(booking_id: str, step: str, description: str,
                       photo_url: Optional[str] = None, people_ahead: Optional[int] = None):
    await db.timeline.insert_one({
        "id": new_id(),
        "booking_id": booking_id,
        "step": step,
        "description": description,
        "photo_url": photo_url,
        "people_ahead": people_ahead,
        "created_at": iso(now_utc()),
    })
