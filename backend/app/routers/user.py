"""User (customer) router. All endpoints under /api/user/*.

Operates on principal.profile_user. Bookings mirror to driver tasks via
db.tasks (booking_id linkage) so drivers see them as offers.
"""
from typing import Optional, List
from datetime import timedelta, datetime
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
import asyncio
import hashlib
import random
import secrets
import math

from ..db import db
from ..helpers import new_id, now_utc, iso, clean_doc, compute_surge
from ..security import require_role
from ..services.notify import push, add_timeline
from ..services import realtime
from ..settings import (
    PRICE_PER_MIN, WALLET_MIN_BALANCE, EXTENSION_BUFFER_RATIO, JWT_SECRET,
)
from ..seed import CATEGORIES, SEED_STANDERS, PRESET_DESTINATIONS, PROOF_IMAGES

router = APIRouter(prefix="/api/user", tags=["user"])


# ── Models ──────────────────────────────────────────────────────────────────
class WalletTopUp(BaseModel):
    amount: float
    method: str = "card"


class BookingCreate(BaseModel):
    stander_id: str
    destination_name: str
    destination_address: str
    destination_lat: float
    destination_lng: float
    category: str
    duration_minutes: int
    instructions: Optional[str] = ""
    prompt_people_thresholds: List[int] = [10, 5, 1]
    # Real, online driver to dispatch to. If set, only THIS driver sees the offer.
    # If unset, the offer goes into the public pool (legacy behavior).
    driver_principal_id: Optional[str] = None


class ExtensionRequest(BaseModel):
    extra_minutes: int = 30


class ReviewRequest(BaseModel):
    rating: int
    review: Optional[str] = ""
    tip_amount: float = 0


class DisputeRequest(BaseModel):
    booking_id: Optional[str] = None
    subject: str
    description: str


class ChatMessage(BaseModel):
    text: str


class HandoffRequest(BaseModel):
    qr_code: str


# ── Helpers ─────────────────────────────────────────────────────────────────
def _up(p: dict) -> dict:
    return p.get("profile_user") or {}


def rotating_qr_token(booking_id: str) -> str:
    window = int(now_utc().timestamp() // 180)
    raw = f"{booking_id}:{window}:{JWT_SECRET}"
    return hashlib.sha256(raw.encode()).hexdigest()[:16].upper()


async def _inc_user_field(uid: str, field: str, delta: float):
    await db.principals.update_one({"id": uid}, {"$inc": {f"profile_user.{field}": delta}})


# ── Wallet ──────────────────────────────────────────────────────────────────
@router.get("/wallet")
async def get_wallet(p: dict = Depends(require_role("user"))):
    u = _up(p)
    return {
        "balance": u.get("wallet_balance", 0),
        "locked": u.get("wallet_locked", 0),
        "available": u.get("wallet_balance", 0) - u.get("wallet_locked", 0),
        "min_balance_required": WALLET_MIN_BALANCE,
        "has_payment_method": u.get("has_payment_method", False),
        "currency": "INR",
        "is_withdrawable": False,
    }


@router.post("/wallet/topup")
async def wallet_topup(body: WalletTopUp, p: dict = Depends(require_role("user"))):
    if body.amount < 100:
        raise HTTPException(400, "Minimum top-up is ₹100")
    if body.amount > 50000:
        raise HTTPException(400, "Maximum top-up is ₹50,000")
    await db.principals.update_one(
        {"id": p["id"]},
        {"$inc": {"profile_user.wallet_balance": body.amount},
         "$set": {"profile_user.has_payment_method": True}},
    )
    txn = {
        "id": new_id(), "user_id": p["id"], "type": "topup",
        "amount": body.amount, "method": body.method, "status": "success",
        "description": f"Wallet top-up via {body.method}",
        "created_at": iso(now_utc()),
    }
    await db.transactions.insert_one(txn)
    await push(p["id"], "Wallet Topped Up", f"₹{body.amount:.0f} added to your wallet.", "wallet")
    return {"success": True, "transaction": clean_doc(txn)}


@router.get("/wallet/transactions")
async def transactions(p: dict = Depends(require_role("user"))):
    return await db.transactions.find({"user_id": p["id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)


# ── Discovery ───────────────────────────────────────────────────────────────
@router.get("/categories")
async def get_categories():
    return CATEGORIES


@router.get("/standers/nearby")
async def standers_nearby(lat: float = 12.9716, lng: float = 77.5946,
                          p: dict = Depends(require_role("user"))):
    out = []
    for s in SEED_STANDERS:
        out.append({
            "id": s["id"], "name": s["name"], "rating": s["rating"],
            "total_jobs": s["total_jobs"], "avatar": s["avatar"],
            "lat": lat + s["lat_offset"], "lng": lng + s["lng_offset"],
            "badges": s["badges"], "eta_minutes": random.randint(5, 15),
            "price_per_min": PRICE_PER_MIN, "available": True,
        })
    return out


@router.get("/drivers/live")
async def drivers_live(lat: float = 12.9716, lng: float = 77.5946,
                       include_seed: bool = True,
                       p: dict = Depends(require_role("user"))):
    """Real, currently-online workers (filter: profile_worker.online == True).

    The list updates client-side via the WS `presence` event whenever any
    worker toggles their online status. Set include_seed=false to suppress
    the demo SEED_STANDERS and only see real workers.
    """
    cursor = db.principals.find(
        {"roles": "worker", "profile_worker.online": True,
         "profile_worker.kyc_status": "approved"},
        {"_id": 0, "id": 1, "phone": 1, "profile_worker": 1},
    )
    real = []
    async for w in cursor:
        prof = w.get("profile_worker") or {}
        real.append({
            "id": w["id"],  # this is a real principal_id — pass to /api/user/bookings as driver_principal_id
            "kind": "worker",
            "name": prof.get("full_name") or w["phone"][-4:],
            "rating": 5.0,
            "total_jobs": 0,
            "avatar": None,
            "lat": prof.get("last_lat") or lat,
            "lng": prof.get("last_lon") or lng,
            "badges": ["Live"],
            "eta_minutes": 5,
            "price_per_min": PRICE_PER_MIN,
            "available": True,
        })

    if not include_seed:
        return real

    # Mock standers for demo when no real driver is online
    seeded = []
    for s in SEED_STANDERS:
        seeded.append({
            "id": s["id"], "kind": "seed",
            "name": s["name"], "rating": s["rating"],
            "total_jobs": s["total_jobs"], "avatar": s["avatar"],
            "lat": lat + s["lat_offset"], "lng": lng + s["lng_offset"],
            "badges": s["badges"], "eta_minutes": random.randint(5, 15),
            "price_per_min": PRICE_PER_MIN, "available": True,
        })
    return real + seeded


@router.get("/standers/{stander_id}")
async def get_stander(stander_id: str, p: dict = Depends(require_role("user"))):
    s = next((x for x in SEED_STANDERS if x["id"] == stander_id), None)
    if not s:
        raise HTTPException(404, "Stander not found")
    return {
        "id": s["id"], "name": s["name"], "rating": s["rating"],
        "total_jobs": s["total_jobs"], "avatar": s["avatar"],
        "badges": s["badges"], "price_per_min": PRICE_PER_MIN,
        "bio": "Professional queue stander with verified track record.",
    }


@router.get("/destinations/search")
async def search_destinations(q: str = "", p: dict = Depends(require_role("user"))):
    if q:
        ql = q.lower()
        return [d for d in PRESET_DESTINATIONS
                if ql in d["name"].lower() or ql in d["address"].lower()]
    return PRESET_DESTINATIONS


# ── Bookings ────────────────────────────────────────────────────────────────
@router.post("/bookings/estimate")
async def estimate(body: BookingCreate, p: dict = Depends(require_role("user"))):
    base = body.duration_minutes * PRICE_PER_MIN
    buffer = int(base * EXTENSION_BUFFER_RATIO)
    return {
        "duration_minutes": body.duration_minutes, "price_per_min": PRICE_PER_MIN,
        "base_fare": base, "extension_buffer": buffer,
        "total_lock_amount": base + buffer, "currency": "INR",
    }


@router.post("/bookings")
async def create_booking(body: BookingCreate, p: dict = Depends(require_role("user"))):
    u = _up(p)
    base = body.duration_minutes * PRICE_PER_MIN
    buffer = int(base * EXTENSION_BUFFER_RATIO)
    total_lock = base + buffer
    available = u.get("wallet_balance", 0) - u.get("wallet_locked", 0)

    if u.get("wallet_balance", 0) < WALLET_MIN_BALANCE:
        raise HTTPException(400, f"Minimum wallet balance of ₹{WALLET_MIN_BALANCE} required. Please top up.")
    if available < total_lock:
        raise HTTPException(400, f"Insufficient balance. Need ₹{total_lock}, available ₹{available}.")

    # Resolve the target. Two paths:
    #   1. driver_principal_id set → real online worker (preferred). Validate they exist + online.
    #   2. otherwise fall back to the seed catalogue for demo bookings.
    real_driver = None
    if body.driver_principal_id:
        real_driver = await db.principals.find_one(
            {"id": body.driver_principal_id, "roles": "worker",
             "profile_worker.online": True, "profile_worker.kyc_status": "approved"},
            {"_id": 0},
        )
        if not real_driver:
            raise HTTPException(409, "Selected driver is no longer available. Please pick another.")
        prof = real_driver.get("profile_worker") or {}
        stander = {
            "id": real_driver["id"],
            "name": prof.get("full_name") or real_driver["phone"][-4:],
            "avatar": None,
            "rating": 5.0,
        }
    else:
        stander = next((s for s in SEED_STANDERS if s["id"] == body.stander_id), None)
        if not stander:
            raise HTTPException(404, "Stander not found")

    booking_id = new_id()
    start = now_utc()
    booking = {
        "id": booking_id, "user_id": p["id"],
        "stander_id": body.stander_id, "stander_name": stander["name"],
        "stander_avatar": stander["avatar"], "stander_rating": stander["rating"],
        "stander_principal_id": None,  # filled when a real driver accepts
        "destination_name": body.destination_name,
        "destination_address": body.destination_address,
        "destination_lat": body.destination_lat,
        "destination_lng": body.destination_lng,
        "category": body.category, "duration_minutes": body.duration_minutes,
        "instructions": body.instructions, "prompt_thresholds": body.prompt_people_thresholds,
        "price_per_min": PRICE_PER_MIN, "base_fare": base, "extension_buffer": buffer,
        "locked_amount": total_lock, "total_paid": 0, "status": "dispatched",
        "created_at": iso(start), "started_at": iso(start),
        "expires_at": iso(start + timedelta(minutes=body.duration_minutes)),
        "ended_at": None, "current_people_ahead": random.randint(25, 45),
        "extensions": [], "reviewed": False,
    }
    await db.bookings.insert_one(booking)
    await _inc_user_field(p["id"], "wallet_locked", total_lock)
    await db.transactions.insert_one({
        "id": new_id(), "user_id": p["id"], "type": "booking_lock",
        "amount": -total_lock, "booking_id": booking_id, "status": "locked",
        "description": f"Locked for booking at {body.destination_name}",
        "created_at": iso(now_utc()),
    })
    await add_timeline(booking_id, "dispatched",
                       f"{stander['name']} has been dispatched to {body.destination_name}.")

    # ── Cross-app: mirror as a driver task so workers see it as an offer ──
    surge = compute_surge(body.destination_lat, body.destination_lng, body.category)
    payout_usd = round((base / 80.0) * surge["multiplier"], 2)  # rough INR→USD for demo
    task_id = new_id()
    task_doc = {
        "id": task_id, "category": body.category, "venue_name": body.destination_name,
        "lat": body.destination_lat, "lon": body.destination_lng, "distance_km": 0.0,
        "base_payout": round(base / 80.0, 2),
        "surge_multiplier": surge["multiplier"], "surge_reason": surge["reason"],
        "payout": payout_usd, "est_duration_min": body.duration_minutes,
        "status": "open", "customer_name": (p.get("phone") or "")[-4:],
        "qr_secret": secrets.token_urlsafe(12),
        "booking_id": booking_id,
        # When dispatched to a real driver, only they see this in /offers.
        "assigned_worker_id": real_driver["id"] if real_driver else None,
        "created_at": iso(now_utc()),
        "offer_expires_at": iso(now_utc() + timedelta(minutes=5)),
    }
    await db.tasks.insert_one(task_doc)

    # Real-time push to the targeted driver — they get a popup immediately, no polling delay.
    if real_driver:
        await realtime.send_to(real_driver["id"], "new_offer", {
            "task_id": task_id,
            "booking_id": booking_id,
            "venue_name": body.destination_name,
            "lat": body.destination_lat,
            "lon": body.destination_lng,
            "payout": payout_usd,
            "surge_multiplier": surge["multiplier"],
            "est_duration_min": body.duration_minutes,
            "customer_name": (p.get("phone") or "")[-4:],
        })

    await push(p["id"], "Booking Confirmed",
               f"{stander['name']} is on the way to {body.destination_name}.",
               "booking", booking_id=booking_id)
    return clean_doc(booking)


@router.get("/bookings")
async def list_bookings(status: Optional[str] = None, p: dict = Depends(require_role("user"))):
    q = {"user_id": p["id"]}
    if status:
        if status == "active":
            q["status"] = {"$in": ["dispatched", "arrived", "in_line", "nearing_front", "handoff_ready"]}
        else:
            q["status"] = status
    return await db.bookings.find(q, {"_id": 0}).sort("created_at", -1).to_list(200)


@router.get("/bookings/{booking_id}")
async def get_booking(booking_id: str, p: dict = Depends(require_role("user"))):
    b = await db.bookings.find_one({"id": booking_id, "user_id": p["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Booking not found")
    return b


@router.get("/bookings/{booking_id}/timeline")
async def get_timeline(booking_id: str, p: dict = Depends(require_role("user"))):
    b = await db.bookings.find_one({"id": booking_id, "user_id": p["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Booking not found")
    return await db.timeline.find({"booking_id": booking_id}, {"_id": 0}).sort("created_at", 1).to_list(200)


@router.get("/bookings/{booking_id}/qr")
async def get_qr(booking_id: str, p: dict = Depends(require_role("user"))):
    b = await db.bookings.find_one({"id": booking_id, "user_id": p["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Booking not found")
    code = rotating_qr_token(booking_id)
    now_s = now_utc().timestamp()
    next_boundary = (int(now_s // 180) + 1) * 180
    return {
        "booking_id": booking_id, "qr_code": code,
        "qr_payload": f"QH|{booking_id}|{code}",
        "expires_in_seconds": int(next_boundary - now_s),
        "rotated_every": 180,
    }


@router.post("/bookings/{booking_id}/extend")
async def extend(booking_id: str, body: ExtensionRequest, p: dict = Depends(require_role("user"))):
    b = await db.bookings.find_one({"id": booking_id, "user_id": p["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Booking not found")
    if b["status"] in ("completed", "cancelled"):
        raise HTTPException(400, "Booking already ended")
    extra_cost = body.extra_minutes * PRICE_PER_MIN
    u = _up(p)
    avail = u.get("wallet_balance", 0) - u.get("wallet_locked", 0)
    if avail < extra_cost:
        raise HTTPException(400, f"Insufficient balance. Need ₹{extra_cost}, available ₹{avail}.")
    new_expires = datetime.fromisoformat(b["expires_at"]) + timedelta(minutes=body.extra_minutes)
    extension = {"id": new_id(), "minutes": body.extra_minutes,
                 "cost": extra_cost, "at": iso(now_utc())}
    await db.bookings.update_one({"id": booking_id}, {
        "$set": {"expires_at": iso(new_expires),
                 "duration_minutes": b["duration_minutes"] + body.extra_minutes,
                 "locked_amount": b["locked_amount"] + extra_cost},
        "$push": {"extensions": extension},
    })
    await _inc_user_field(p["id"], "wallet_locked", extra_cost)
    await db.transactions.insert_one({
        "id": new_id(), "user_id": p["id"], "type": "extension_lock",
        "amount": -extra_cost, "booking_id": booking_id, "status": "locked",
        "description": f"Extended booking by {body.extra_minutes} min",
        "created_at": iso(now_utc()),
    })
    await add_timeline(booking_id, "extended", f"Booking extended by {body.extra_minutes} minutes.")
    await push(p["id"], "Booking Extended",
               f"+{body.extra_minutes} minutes added. ₹{extra_cost} locked.",
               "booking", booking_id=booking_id)
    return await db.bookings.find_one({"id": booking_id}, {"_id": 0})


async def _settle(booking_id: str, user_id: str, completed: bool = True) -> dict:
    b = await db.bookings.find_one({"id": booking_id}, {"_id": 0})
    if not b or b["status"] in ("completed", "cancelled"):
        return b
    started = datetime.fromisoformat(b["started_at"])
    elapsed = min(b["duration_minutes"], max(1, int((now_utc() - started).total_seconds() // 60)))
    actual_cost = elapsed * PRICE_PER_MIN
    locked = b["locked_amount"]
    refund = max(0, locked - actual_cost)
    await db.principals.update_one({"id": user_id}, {
        "$inc": {"profile_user.wallet_locked": -locked,
                 "profile_user.wallet_balance": -actual_cost},
    })
    await db.transactions.insert_one({
        "id": new_id(), "user_id": user_id, "type": "booking_charge",
        "amount": -actual_cost, "booking_id": booking_id, "status": "success",
        "description": f"Paid {b['stander_name']} for {elapsed} min",
        "created_at": iso(now_utc()),
    })
    if refund > 0:
        await db.transactions.insert_one({
            "id": new_id(), "user_id": user_id, "type": "refund",
            "amount": 0, "booking_id": booking_id, "status": "success",
            "description": f"Unused buffer ₹{refund} unlocked back to available balance",
            "created_at": iso(now_utc()),
        })
    await db.bookings.update_one({"id": booking_id}, {"$set": {
        "status": "completed" if completed else "cancelled",
        "ended_at": iso(now_utc()), "actual_minutes": elapsed,
        "total_paid": actual_cost, "refunded_amount": refund,
    }})
    return await db.bookings.find_one({"id": booking_id}, {"_id": 0})


@router.post("/bookings/{booking_id}/end")
async def end_booking(booking_id: str, p: dict = Depends(require_role("user"))):
    b = await db.bookings.find_one({"id": booking_id, "user_id": p["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Booking not found")
    result = await _settle(booking_id, p["id"], completed=True)
    await add_timeline(booking_id, "completed", "Booking ended by user.")
    await push(p["id"], "Booking Completed",
               f"Your booking at {b['destination_name']} has ended.",
               "booking", booking_id=booking_id)
    return result


@router.post("/bookings/{booking_id}/handoff")
async def handoff(booking_id: str, body: HandoffRequest, p: dict = Depends(require_role("user"))):
    b = await db.bookings.find_one({"id": booking_id, "user_id": p["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Booking not found")
    expected = rotating_qr_token(booking_id)
    code = body.qr_code.split("|")[-1] if "|" in body.qr_code else body.qr_code
    if code != expected:
        raise HTTPException(400, "Invalid or expired QR code")
    await add_timeline(booking_id, "handoff_verified", "QR verified. Handoff completed.")
    return {"success": True, "booking": await _settle(booking_id, p["id"], completed=True)}


@router.post("/bookings/{booking_id}/simulate-next")
async def simulate(booking_id: str, p: dict = Depends(require_role("user"))):
    b = await db.bookings.find_one({"id": booking_id, "user_id": p["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Booking not found")
    flow = ["dispatched", "arrived", "in_line", "nearing_front", "handoff_ready"]
    if b["status"] not in flow:
        return b
    idx = flow.index(b["status"])
    if idx >= len(flow) - 1:
        return b
    nxt = flow[idx + 1]
    msgs = {
        "arrived": ("Arrived at venue", f"{b['stander_name']} has arrived at {b['destination_name']}."),
        "in_line": ("Joined the line", f"In line with approximately {random.randint(15,30)} people ahead."),
        "nearing_front": ("Nearing the front!", "Only a few people left — start heading over!"),
        "handoff_ready": ("Ready for handoff", "Your Stander is at the front. Show your QR now."),
    }
    title, body_txt = msgs[nxt]
    photo = random.choice(PROOF_IMAGES.get(nxt, [])) if nxt in PROOF_IMAGES else None
    people_ahead = None
    if nxt == "in_line":
        people_ahead = random.randint(15, 25)
    elif nxt == "nearing_front":
        people_ahead = random.randint(1, 5)
    elif nxt == "handoff_ready":
        people_ahead = 0
    upd = {"status": nxt}
    if people_ahead is not None:
        upd["current_people_ahead"] = people_ahead
    await db.bookings.update_one({"id": booking_id}, {"$set": upd})
    await add_timeline(booking_id, nxt, body_txt, photo_url=photo, people_ahead=people_ahead)
    await push(p["id"], title, body_txt, "booking", booking_id=booking_id, photo_url=photo)
    if people_ahead is not None and people_ahead > 0:
        for threshold in b.get("prompt_thresholds", []):
            if people_ahead <= threshold:
                await push(p["id"], f"~{threshold} people remaining",
                           f"You requested an alert — only {people_ahead} people ahead.",
                           "prompt", booking_id=booking_id)
                break
    return await db.bookings.find_one({"id": booking_id}, {"_id": 0})


# ── Reviews / Chat / Notifications / Disputes ───────────────────────────────
@router.post("/bookings/{booking_id}/review")
async def review(booking_id: str, body: ReviewRequest, p: dict = Depends(require_role("user"))):
    b = await db.bookings.find_one({"id": booking_id, "user_id": p["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Booking not found")
    if b.get("reviewed"):
        raise HTTPException(400, "Already reviewed")
    if not (1 <= body.rating <= 5):
        raise HTTPException(400, "Rating must be 1-5")
    rev = {
        "id": new_id(), "booking_id": booking_id, "user_id": p["id"],
        "stander_id": b["stander_id"], "stander_name": b["stander_name"],
        "rating": body.rating, "review": body.review, "tip_amount": body.tip_amount,
        "created_at": iso(now_utc()),
    }
    await db.reviews.insert_one(rev)
    if body.tip_amount > 0:
        u = _up(p)
        avail = u.get("wallet_balance", 0) - u.get("wallet_locked", 0)
        if avail < body.tip_amount:
            raise HTTPException(400, "Insufficient balance for tip")
        await _inc_user_field(p["id"], "wallet_balance", -body.tip_amount)
        await db.transactions.insert_one({
            "id": new_id(), "user_id": p["id"], "type": "tip",
            "amount": -body.tip_amount, "booking_id": booking_id, "status": "success",
            "description": f"Tip to {b['stander_name']}", "created_at": iso(now_utc()),
        })
    await db.bookings.update_one({"id": booking_id}, {"$set": {"reviewed": True, "rating": body.rating}})
    return clean_doc(rev)


@router.get("/bookings/{booking_id}/messages")
async def get_messages(booking_id: str, p: dict = Depends(require_role("user"))):
    b = await db.bookings.find_one({"id": booking_id, "user_id": p["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Booking not found")
    return await db.messages.find({"booking_id": booking_id}, {"_id": 0}).sort("created_at", 1).to_list(500)


@router.post("/bookings/{booking_id}/messages")
async def send_message(booking_id: str, body: ChatMessage, p: dict = Depends(require_role("user"))):
    b = await db.bookings.find_one({"id": booking_id, "user_id": p["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Booking not found")
    msg = {
        "id": new_id(), "booking_id": booking_id, "sender": "user",
        "text": body.text, "created_at": iso(now_utc()),
    }
    await db.messages.insert_one(msg)

    async def fake_reply():
        await asyncio.sleep(1.8)
        replies = ["Got it! I'll keep you posted.", "Sure thing, on it.",
                   "Understood. Almost there.", "Thanks — all good on my side.",
                   "Copy that. I'll text once I'm closer to the front."]
        await db.messages.insert_one({
            "id": new_id(), "booking_id": booking_id, "sender": "stander",
            "text": random.choice(replies), "created_at": iso(now_utc()),
        })

    asyncio.create_task(fake_reply())
    return clean_doc(msg)


@router.get("/notifications")
async def notifications(p: dict = Depends(require_role("user"))):
    return await db.notifications.find({"principal_id": p["id"]}, {"_id": 0}).sort("created_at", -1).limit(100).to_list(100)


@router.post("/notifications/mark-all-read")
async def mark_read(p: dict = Depends(require_role("user"))):
    await db.notifications.update_many({"principal_id": p["id"], "read": False},
                                       {"$set": {"read": True}})
    return {"success": True}


@router.get("/notifications/unread-count")
async def unread(p: dict = Depends(require_role("user"))):
    c = await db.notifications.count_documents({"principal_id": p["id"], "read": False})
    return {"count": c}


@router.post("/disputes")
async def create_dispute(body: DisputeRequest, p: dict = Depends(require_role("user"))):
    d = {
        "id": new_id(), "principal_id": p["id"], "user_id": p["id"],
        "booking_id": body.booking_id, "subject": body.subject,
        "description": body.description, "status": "open",
        "created_at": iso(now_utc()), "updates": [],
    }
    await db.disputes.insert_one(d)
    await push(p["id"], "Dispute Filed",
               "Your dispute has been filed. Our team will respond soon.", "dispute")
    return clean_doc(d)


@router.get("/disputes")
async def list_disputes(p: dict = Depends(require_role("user"))):
    return await db.disputes.find({"user_id": p["id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)


@router.get("/disputes/{dispute_id}")
async def get_dispute(dispute_id: str, p: dict = Depends(require_role("user"))):
    d = await db.disputes.find_one({"id": dispute_id, "user_id": p["id"]}, {"_id": 0})
    if not d:
        raise HTTPException(404, "Dispute not found")
    return d


@router.get("/")
async def root():
    return {"service": "User API", "status": "ok", "time": iso(now_utc())}
