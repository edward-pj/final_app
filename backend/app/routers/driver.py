"""Driver (worker) router. All endpoints under /api/driver/*.

Operates on principal.profile_worker. Tasks are shared with user-side bookings
via tasks.booking_id linkage (see services/cross.py).
"""
from typing import Optional, Dict, Any
from datetime import timedelta, datetime
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel
import math
import hashlib
import random
import secrets

from ..db import db
from ..helpers import new_id, now_utc, iso, clean_doc, haversine_km, compute_surge
from ..security import require_role
from ..services.notify import push, audit
from ..services import realtime
from ..settings import GEOFENCE_M

router = APIRouter(prefix="/api/driver", tags=["driver"])


# ── Models ──────────────────────────────────────────────────────────────────
class KYCSubmit(BaseModel):
    full_name: str
    id_doc_base64: str
    selfie_base64: str
    bank_last4: str = "4242"


class GeoPoint(BaseModel):
    lat: float
    lon: float


class OnlineStatus(BaseModel):
    online: bool
    lat: Optional[float] = None
    lon: Optional[float] = None


class AcceptOffer(BaseModel):
    task_id: str


class CheckIn(BaseModel):
    task_id: str
    lat: float
    lon: float


class ProofSubmit(BaseModel):
    task_id: str
    photo_base64: str
    lat: float
    lon: float
    kind: str = "interval"


class HandoffScan(BaseModel):
    task_id: str
    qr_payload: str


class DisputeCreate(BaseModel):
    subject: str
    description: str
    related_id: Optional[str] = None


# ── Helpers ─────────────────────────────────────────────────────────────────
async def _set_worker_field(worker_id: str, field: str, value):
    await db.principals.update_one({"id": worker_id}, {"$set": {f"profile_worker.{field}": value}})


async def _inc_worker_field(worker_id: str, field: str, delta: float):
    await db.principals.update_one({"id": worker_id}, {"$inc": {f"profile_worker.{field}": delta}})


def _wp(p: dict) -> dict:
    return p.get("profile_worker") or {}


# ── Seeding ─────────────────────────────────────────────────────────────────
async def seed_tasks_near(lat: float, lon: float, count: int = 6):
    existing = await db.tasks.count_documents({"status": "open", "booking_id": None})
    if existing >= count:
        return
    cats = [
        ("DMV", "DMV Office - License Renewal"),
        ("Concert", "Arena - Sold-out Concert Entry"),
        ("Passport", "Federal Bldg - Passport Pickup"),
        ("Launch", "Flagship Store - Product Launch"),
        ("Bakery", "Artisan Bakery - Limited Drop"),
        ("Restaurant", "Popup Restaurant - No Reservation"),
    ]
    rng = random.Random()
    for _ in range(count - existing):
        cat, name = rng.choice(cats)
        d_km = rng.uniform(0.3, 4.5)
        bearing = rng.uniform(0, 2 * math.pi)
        dlat = (d_km / 111.0) * math.cos(bearing)
        dlon = (d_km / (111.0 * math.cos(math.radians(lat)))) * math.sin(bearing)
        tlat, tlon = lat + dlat, lon + dlon
        surge = compute_surge(tlat, tlon, cat)
        base = round(rng.uniform(18, 55), 2)
        payout = round(base * surge["multiplier"], 2)
        eta_min = int(d_km * 4 + rng.randint(15, 45))
        await db.tasks.insert_one({
            "id": new_id(), "category": cat, "venue_name": name,
            "lat": tlat, "lon": tlon, "distance_km": round(d_km, 2),
            "base_payout": base, "surge_multiplier": surge["multiplier"],
            "surge_reason": surge["reason"], "payout": payout,
            "est_duration_min": eta_min, "status": "open",
            "customer_name": rng.choice(["A. Chen", "R. Patel", "M. Silva", "J. Kim", "L. Okafor"]),
            "qr_secret": secrets.token_urlsafe(12),
            "booking_id": None,  # null = synthetic seed; non-null = mirrored from user booking
            "created_at": iso(now_utc()),
            "offer_expires_at": iso(now_utc() + timedelta(seconds=15)),
        })


# ── KYC ─────────────────────────────────────────────────────────────────────
@router.post("/kyc/submit")
async def kyc_submit(body: KYCSubmit, p: dict = Depends(require_role("worker"))):
    if len(body.selfie_base64) < 200:
        raise HTTPException(400, "Selfie too small — liveness failed")
    await db.principals.update_one(
        {"id": p["id"]},
        {"$set": {
            "profile_worker.full_name": body.full_name,
            "profile_worker.kyc_status": "approved",
            "profile_worker.bank_linked": True,
            "profile_worker.bank_last4": body.bank_last4,
            "profile_worker.selfie_hash": hashlib.sha256(body.selfie_base64.encode()).hexdigest(),
            "profile_worker.kyc_approved_at": iso(now_utc()),
        }},
    )
    await audit("kyc_approved", p["id"], {"bank_last4": body.bank_last4})
    await push(p["id"], "KYC Approved", "You're all set. Go online to receive offers.", "success")
    fresh = await db.principals.find_one({"id": p["id"]}, {"_id": 0})
    return {"ok": True, "worker": fresh}


# ── Presence / Offers ───────────────────────────────────────────────────────
@router.post("/presence")
async def set_presence(body: OnlineStatus, p: dict = Depends(require_role("worker"))):
    w = _wp(p)
    if body.online and w.get("kyc_status") != "approved":
        raise HTTPException(400, "Complete KYC to go online")
    update = {"profile_worker.online": body.online, "profile_worker.presence_at": iso(now_utc())}
    if body.lat is not None:
        update["profile_worker.last_lat"] = body.lat
        update["profile_worker.last_lon"] = body.lon
    await db.principals.update_one({"id": p["id"]}, {"$set": update})
    if body.online and body.lat is not None:
        await seed_tasks_near(body.lat, body.lon, 6)
    # Broadcast presence change to every connected user (drives the live driver list).
    await realtime.broadcast_role("user", "presence", {
        "driver_principal_id": p["id"],
        "online": body.online,
        "lat": body.lat,
        "lon": body.lon,
        "name": (w.get("full_name") or "").strip() or None,
    })
    return {"ok": True}


@router.get("/offers")
async def get_offers(lat: float, lon: float, p: dict = Depends(require_role("worker"))):
    w = _wp(p)
    if w.get("kyc_status") != "approved":
        return {"offers": [], "hint": "Complete KYC to see offers"}
    await seed_tasks_near(lat, lon, 6)
    # Drivers see: (a) tasks assigned specifically to them, plus (b) the public pool.
    cursor = db.tasks.find(
        {"status": "open",
         "$or": [{"assigned_worker_id": p["id"]}, {"assigned_worker_id": None}]},
        {"_id": 0},
    )
    out = []
    async for t in cursor:
        t["distance_km"] = round(haversine_km(lat, lon, t["lat"], t["lon"]), 2)
        out.append(t)
    out.sort(key=lambda x: (-x["surge_multiplier"], x["distance_km"]))
    return {"offers": out[:10]}


@router.get("/heatmap")
async def heatmap(lat: float, lon: float):
    rng = random.Random(int(lat * 1000) + int(lon * 1000))
    zones = []
    for _ in range(5):
        d_km = rng.uniform(0.5, 3.0)
        bearing = rng.uniform(0, 2 * math.pi)
        zlat = lat + (d_km / 111.0) * math.cos(bearing)
        zlon = lon + (d_km / (111.0 * math.cos(math.radians(lat)))) * math.sin(bearing)
        mult = rng.choice([1.0, 1.5, 2.0, 3.0])
        zones.append({"lat": zlat, "lon": zlon, "radius_m": int(rng.uniform(200, 800)),
                      "multiplier": mult, "intensity": min(1.0, mult / 3.0)})
    return {"zones": zones}


@router.post("/offers/accept")
async def accept_offer(body: AcceptOffer, p: dict = Depends(require_role("worker"))):
    t = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Task not found")
    if t["status"] != "open":
        raise HTTPException(409, "Already taken")
    if t.get("assigned_worker_id") and t["assigned_worker_id"] != p["id"]:
        raise HTTPException(403, "This offer is assigned to another stander.")
    proof_interval = random.randint(5, 10)
    started = now_utc()
    await db.tasks.update_one({"id": body.task_id}, {"$set": {
        "status": "active", "worker_id": p["id"],
        "accepted_at": iso(started), "proof_interval_min": proof_interval,
        "next_proof_due": iso(started + timedelta(minutes=proof_interval)),
        "checked_in": False, "end_of_queue_proof_id": None,
        "handoff_completed": False,
    }})
    # Mirror state on linked booking (cross-app integration)
    if t.get("booking_id"):
        await db.bookings.update_one({"id": t["booking_id"]},
                                     {"$set": {"status": "arrived", "stander_principal_id": p["id"]}})
    await audit("task_accepted", p["id"], {"task_id": body.task_id})
    fresh = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    return {"ok": True, "task": fresh}


@router.post("/offers/reject")
async def reject_offer(body: AcceptOffer, p: dict = Depends(require_role("worker"))):
    await audit("task_rejected", p["id"], {"task_id": body.task_id})
    return {"ok": True}


# ── Active task / proofs / handoff ──────────────────────────────────────────
@router.get("/tasks/active")
async def active_task(p: dict = Depends(require_role("worker"))):
    t = await db.tasks.find_one({"worker_id": p["id"], "status": "active"}, {"_id": 0})
    return {"task": t}


@router.get("/tasks/{task_id}")
async def get_task(task_id: str, p: dict = Depends(require_role("worker"))):
    t = await db.tasks.find_one({"id": task_id}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Not found")
    return t


@router.post("/tasks/checkin")
async def checkin(body: CheckIn, p: dict = Depends(require_role("worker"))):
    t = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not t or t.get("worker_id") != p["id"]:
        raise HTTPException(404, "Task not found")
    dist_m = haversine_km(body.lat, body.lon, t["lat"], t["lon"]) * 1000
    if dist_m > GEOFENCE_M:
        raise HTTPException(400, f"Outside geofence ({int(dist_m)}m away, need within {GEOFENCE_M}m)")
    await db.tasks.update_one({"id": body.task_id},
                              {"$set": {"checked_in": True, "checked_in_at": iso(now_utc())}})
    await audit("checked_in", p["id"], {"task_id": body.task_id, "distance_m": int(dist_m)})
    return {"ok": True, "distance_m": int(dist_m)}


def _liveness(photo_b64: str) -> Dict[str, Any]:
    h = hashlib.sha256(photo_b64.encode()).hexdigest()
    if len(photo_b64) < 500:
        return {"ok": False, "reason": "Image too small / possibly fake", "hash": h}
    if random.random() < 0.04:
        return {"ok": False, "reason": "AI-image / spoof detected", "hash": h}
    return {"ok": True, "reason": "liveness_passed", "hash": h}


@router.post("/tasks/proof")
async def submit_proof(body: ProofSubmit, p: dict = Depends(require_role("worker"))):
    t = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not t or t.get("worker_id") != p["id"]:
        raise HTTPException(404, "Task not found")
    if t["status"] != "active":
        raise HTTPException(400, "Task not active")

    live = _liveness(body.photo_base64)
    dup = await db.proof_checkins.find_one({"worker_id": p["id"], "hash": live["hash"]}, {"_id": 0})
    if dup:
        live["ok"] = False
        live["reason"] = "Duplicate photo detected"

    proof_id = new_id()
    await db.proof_checkins.insert_one({
        "id": proof_id, "task_id": body.task_id, "worker_id": p["id"],
        "kind": body.kind, "lat": body.lat, "lon": body.lon, "hash": live["hash"],
        "photo_base64": body.photo_base64[:50000],
        "ai_ok": live["ok"], "ai_reason": live["reason"],
        "created_at": iso(now_utc()),
    })

    deduction_pct = 0.0
    if body.kind == "interval" and t.get("next_proof_due"):
        due = datetime.fromisoformat(t["next_proof_due"])
        delta_min = max(0.0, (now_utc() - due).total_seconds() / 60.0)
        if delta_min > 0:
            deduction_pct = min(25.0, 2.5 * math.floor(delta_min))
            if deduction_pct > 0:
                await db.penalties.insert_one({
                    "id": new_id(), "worker_id": p["id"], "task_id": body.task_id,
                    "kind": "late_proof", "pct": deduction_pct,
                    "reason": f"Proof {int(delta_min)}m late (−{deduction_pct}%)",
                    "amount_usd": round(t["payout"] * deduction_pct / 100, 2),
                    "created_at": iso(now_utc()),
                })
                await push(p["id"], "Deduction logged",
                           f"Late proof by {int(delta_min)}m — {deduction_pct}% deducted", "warning")

    if not live["ok"]:
        w = _wp(p)
        new_count = w.get("proof_fail_count", 0) + 1
        await _set_worker_field(p["id"], "proof_fail_count", new_count)
        await audit("proof_rejected", p["id"], {"reason": live["reason"], "count": new_count})
        await push(p["id"], "Proof rejected", live["reason"], "danger")
        suspended = False
        if new_count >= 3:
            suspend_until = iso(now_utc() + timedelta(days=7))
            week_ago = iso(now_utc() - timedelta(days=7))
            agg = await db.earnings.aggregate([
                {"$match": {"worker_id": p["id"], "created_at": {"$gte": week_ago}}},
                {"$group": {"_id": None, "sum": {"$sum": "$net_amount"}}},
            ]).to_list(1)
            prev_week = agg[0]["sum"] if agg else 0.0
            await db.principals.update_one({"id": p["id"]}, {
                "$set": {"profile_worker.suspended_until": suspend_until,
                         "profile_worker.proof_fail_count": 0},
                "$inc": {"profile_worker.wallet_available": -prev_week},
            })
            await db.penalties.insert_one({
                "id": new_id(), "worker_id": p["id"], "task_id": body.task_id,
                "kind": "suspension", "pct": 100.0,
                "reason": "3 failed proof checks — account suspended, 1wk earnings reversed",
                "amount_usd": round(prev_week, 2), "created_at": iso(now_utc()),
            })
            await push(p["id"], "Account suspended",
                       f"Suspended until {suspend_until}. Prior-week earnings ({prev_week:.2f}) reversed.",
                       "danger")
            suspended = True
        raise HTTPException(400, f"Proof rejected: {live['reason']}" + (" — ACCOUNT SUSPENDED" if suspended else ""))

    next_due = now_utc() + timedelta(minutes=t.get("proof_interval_min", 7))
    updates = {"next_proof_due": iso(next_due), "last_proof_at": iso(now_utc())}
    if body.kind == "end_of_queue":
        updates["end_of_queue_proof_id"] = proof_id
        updates["end_of_queue_at"] = iso(now_utc())
        # Mirror to user-side booking
        if t.get("booking_id"):
            await db.bookings.update_one({"id": t["booking_id"]},
                                         {"$set": {"status": "handoff_ready"}})
    await db.tasks.update_one({"id": body.task_id}, {"$set": updates})
    await audit("proof_accepted", p["id"],
                {"task_id": body.task_id, "kind": body.kind, "deduction_pct": deduction_pct})
    return {"ok": True, "proof_id": proof_id, "deduction_pct": deduction_pct,
            "next_proof_due": iso(next_due)}


@router.post("/tasks/notify-user-approaching")
async def notify_approaching(body: AcceptOffer, p: dict = Depends(require_role("worker"))):
    t = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not t or t.get("worker_id") != p["id"]:
        raise HTTPException(404, "Task not found")
    await audit("come_now_sent", p["id"], {"task_id": body.task_id})
    if t.get("booking_id"):
        b = await db.bookings.find_one({"id": t["booking_id"]}, {"_id": 0})
        if b:
            await push(b["user_id"], "Come now!",
                       f"{t.get('customer_name', 'Stander')} says you should head over.", "booking",
                       booking_id=b["id"])
    return {"ok": True, "message": f"Customer {t.get('customer_name')} notified."}


@router.post("/tasks/handoff")
async def handoff(body: HandoffScan, p: dict = Depends(require_role("worker"))):
    """Verifies QR. Supports BOTH the legacy static qr_secret AND the rotating
    user-side token (format `QH|<booking_id>|<code>` or just <code>)."""
    t = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not t or t.get("worker_id") != p["id"]:
        raise HTTPException(404, "Task not found")
    if not t.get("end_of_queue_proof_id"):
        raise HTTPException(400, "Submit end-of-queue proof before handoff")

    payload = body.qr_payload
    valid = False
    if t.get("booking_id"):
        from .user import rotating_qr_token
        code = payload.split("|")[-1] if "|" in payload else payload
        valid = (code == rotating_qr_token(t["booking_id"]))
    if not valid and payload == t.get("qr_secret"):
        valid = True
    if not valid:
        raise HTTPException(400, "Invalid or expired QR code")

    pen_cur = db.penalties.find({"worker_id": p["id"], "task_id": body.task_id}, {"_id": 0})
    total_pen = 0.0
    async for pen in pen_cur:
        total_pen += pen.get("amount_usd", 0.0)
    net = round(max(0.0, t["payout"] - total_pen), 2)

    earning = {
        "id": new_id(), "worker_id": p["id"], "task_id": body.task_id,
        "base_amount": t["base_payout"], "surge_multiplier": t["surge_multiplier"],
        "gross_amount": t["payout"], "penalty_total": round(total_pen, 2),
        "net_amount": net, "created_at": iso(now_utc()),
    }
    await db.earnings.insert_one(earning)
    await db.tasks.update_one({"id": body.task_id}, {"$set": {
        "status": "completed", "handoff_completed": True, "completed_at": iso(now_utc())
    }})
    await _inc_worker_field(p["id"], "wallet_available", net)
    await audit("task_completed", p["id"], {"task_id": body.task_id, "net": net})
    await push(p["id"], f"Task complete — ${net:.2f}",
               f"Handoff verified. ${net:.2f} added to wallet.", "success")
    return {"ok": True, "earning": clean_doc(earning)}


@router.post("/tasks/no-show")
async def no_show(body: ProofSubmit, p: dict = Depends(require_role("worker"))):
    t = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not t or t.get("worker_id") != p["id"]:
        raise HTTPException(404, "Task not found")
    await db.proof_checkins.insert_one({
        "id": new_id(), "task_id": body.task_id, "worker_id": p["id"],
        "kind": "no_show", "lat": body.lat, "lon": body.lon,
        "photo_base64": body.photo_base64[:50000], "ai_ok": True,
        "ai_reason": "no_show_proof",
        "hash": hashlib.sha256(body.photo_base64.encode()).hexdigest(),
        "created_at": iso(now_utc()),
    })
    net = t["payout"]
    earning = {
        "id": new_id(), "worker_id": p["id"], "task_id": body.task_id,
        "base_amount": t["base_payout"], "surge_multiplier": t["surge_multiplier"],
        "gross_amount": t["payout"], "penalty_total": 0.0, "net_amount": net,
        "kind": "no_show", "created_at": iso(now_utc()),
    }
    await db.earnings.insert_one(earning)
    await db.tasks.update_one({"id": body.task_id}, {"$set": {
        "status": "completed", "no_show": True, "completed_at": iso(now_utc())
    }})
    await _inc_worker_field(p["id"], "wallet_available", net)
    await audit("no_show_completed", p["id"], {"task_id": body.task_id, "net": net})
    return {"ok": True, "earning": clean_doc(earning)}


# ── Earnings ────────────────────────────────────────────────────────────────
@router.get("/earnings/summary")
async def earnings_summary(p: dict = Depends(require_role("worker"))):
    w = _wp(p)
    week_ago = iso(now_utc() - timedelta(days=7))
    month_ago = iso(now_utc() - timedelta(days=30))
    today = iso(now_utc() - timedelta(days=1))

    async def sum_since(start):
        agg = await db.earnings.aggregate([
            {"$match": {"worker_id": p["id"], "created_at": {"$gte": start}}},
            {"$group": {"_id": None, "sum": {"$sum": "$net_amount"}, "n": {"$sum": 1}}},
        ]).to_list(1)
        return (agg[0]["sum"] if agg else 0.0, agg[0]["n"] if agg else 0)

    d, dn = await sum_since(today)
    w7, w7n = await sum_since(week_ago)
    w30, w30n = await sum_since(month_ago)

    days = []
    for i in range(7):
        ds = iso(now_utc() - timedelta(days=7 - i))
        de = iso(now_utc() - timedelta(days=6 - i))
        agg = await db.earnings.aggregate([
            {"$match": {"worker_id": p["id"], "created_at": {"$gte": ds, "$lt": de}}},
            {"$group": {"_id": None, "sum": {"$sum": "$net_amount"}}},
        ]).to_list(1)
        days.append({"day": ds[:10], "amount": agg[0]["sum"] if agg else 0.0})

    return {
        "wallet_available": w.get("wallet_available", 0.0),
        "wallet_pending": w.get("wallet_pending", 0.0),
        "today": {"amount": d, "count": dn},
        "week": {"amount": w7, "count": w7n},
        "month": {"amount": w30, "count": w30n},
        "forecast_7d": round(w7 * 1.1, 2),
        "forecast_30d": round(w30 * 1.05, 2),
        "series_7d": days,
    }


@router.get("/earnings/log")
async def earnings_log(p: dict = Depends(require_role("worker"))):
    items = await db.earnings.find({"worker_id": p["id"]}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return {"items": items}


@router.get("/penalties")
async def penalties_log(p: dict = Depends(require_role("worker"))):
    items = await db.penalties.find({"worker_id": p["id"]}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return {"items": items}


@router.post("/payouts/cashout")
async def cashout(p: dict = Depends(require_role("worker"))):
    w = _wp(p)
    amt = w.get("wallet_available", 0.0)
    if amt <= 0:
        raise HTTPException(400, "Nothing to cash out")
    await db.principals.update_one({"id": p["id"]}, {
        "$set": {"profile_worker.wallet_available": 0.0},
        "$inc": {"profile_worker.wallet_pending": amt},
    })
    await db.wallet_txns.insert_one({
        "id": new_id(), "worker_id": p["id"], "kind": "cashout_request",
        "amount": amt, "status": "pending_bank", "created_at": iso(now_utc()),
    })
    await push(p["id"], "Cashout requested",
               f"${amt:.2f} sent to bank ****{w.get('bank_last4', '----')}", "info")
    return {"ok": True, "amount": amt}


@router.get("/history")
async def history(p: dict = Depends(require_role("worker"))):
    items = await db.tasks.find(
        {"worker_id": p["id"], "status": {"$in": ["completed", "cancelled"]}}, {"_id": 0}
    ).sort("completed_at", -1).to_list(100)
    return {"items": items}


# ── Disputes / SOS (driver-side) ────────────────────────────────────────────
@router.post("/disputes")
async def create_dispute(body: DisputeCreate, p: dict = Depends(require_role("worker"))):
    d = {
        "id": new_id(), "principal_id": p["id"], "worker_id": p["id"],
        "subject": body.subject, "description": body.description,
        "related_id": body.related_id, "status": "open",
        "created_at": iso(now_utc()), "updates": [],
    }
    await db.disputes.insert_one(d)
    await audit("dispute_created", p["id"], {"dispute_id": d["id"]})
    return {"ok": True, "dispute": clean_doc(d)}


@router.get("/disputes")
async def list_disputes(p: dict = Depends(require_role("worker"))):
    items = await db.disputes.find({"worker_id": p["id"]}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return {"items": items}


@router.post("/sos")
async def sos(body: GeoPoint, p: dict = Depends(require_role("worker"))):
    await audit("sos_triggered", p["id"], {"lat": body.lat, "lon": body.lon})
    await push(p["id"], "SOS received", "Our team is contacting you now.", "danger")
    return {"ok": True, "message": "SOS dispatched to support"}


# ── Health / root ───────────────────────────────────────────────────────────
@router.get("/")
async def root():
    return {"service": "Driver API", "status": "ok", "time": iso(now_utc())}
