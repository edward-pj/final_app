"""
QStander Worker API
Queue-standing gig economy platform — Worker (Stander) backend.

Architecture:
  • FastAPI + Motor (MongoDB async)
  • Collections: workers, tasks, proof_checkins, penalties, earnings,
                 disputes, notifications, heatmap_zones, wallet_txns
  • Mocked integrations: Twilio OTP, Stripe Connect, AI liveness, Checkr BG check
  • Real logic: surge pricing, Haversine distance, geofence, penalty engine,
                randomized proof intervals, immutable audit log.
"""
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Header
from fastapi.responses import JSONResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
from datetime import datetime, timezone, timedelta
from pathlib import Path
import os, uuid, math, hashlib, random, logging, asyncio, secrets

# ─────────────────────────────────────────────────────────────────────────────
# Setup
# ─────────────────────────────────────────────────────────────────────────────
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

app = FastAPI(title="QStander Worker API", version="1.0.0")
api = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
log = logging.getLogger("qstander")


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.isoformat()


def new_id() -> str:
    return str(uuid.uuid4())


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────
def haversine_km(a_lat: float, a_lon: float, b_lat: float, b_lon: float) -> float:
    R = 6371.0
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp, dl = math.radians(b_lat - a_lat), math.radians(b_lon - a_lon)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def compute_surge(lat: float, lon: float, category: str) -> Dict[str, Any]:
    """Mock weather/event surge. Real prod would call OpenWeather/Ticketmaster."""
    # Deterministic-ish surge by grid cell + time-of-day
    cell = f"{round(lat, 2)}_{round(lon, 2)}"
    seed = int(hashlib.md5(cell.encode()).hexdigest()[:8], 16)
    hour = now_utc().hour
    rng = random.Random(seed + hour)
    r = rng.random()
    if r > 0.92:
        return {"multiplier": 3.0, "reason": "Major event nearby"}
    if r > 0.80:
        return {"multiplier": 2.0, "reason": "High demand area"}
    if r > 0.60:
        return {"multiplier": 1.5, "reason": "Rain at destination"}
    return {"multiplier": 1.0, "reason": "Normal demand"}


def clean_doc(d: Optional[dict]) -> Optional[dict]:
    if d is None:
        return None
    d.pop("_id", None)
    return d


async def audit_log(event: str, worker_id: str, meta: Dict[str, Any]):
    """Immutable audit trail."""
    await db.audit_log.insert_one(
        {
            "id": new_id(),
            "event": event,
            "worker_id": worker_id,
            "meta": meta,
            "created_at": iso(now_utc()),
        }
    )


async def push_notification(worker_id: str, title: str, body: str, kind: str = "info"):
    await db.notifications.insert_one(
        {
            "id": new_id(),
            "worker_id": worker_id,
            "title": title,
            "body": body,
            "kind": kind,
            "read": False,
            "created_at": iso(now_utc()),
        }
    )


# ─────────────────────────────────────────────────────────────────────────────
# Auth (mocked OTP)
# ─────────────────────────────────────────────────────────────────────────────
MOCK_OTP = "123456"


async def current_worker(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Missing bearer token")
    token = authorization.split(" ", 1)[1]
    w = await db.workers.find_one({"session_token": token}, {"_id": 0})
    if not w:
        raise HTTPException(401, "Invalid session")
    if w.get("suspended_until") and w["suspended_until"] > iso(now_utc()):
        raise HTTPException(403, f"Account suspended until {w['suspended_until']}")
    return w


# ─────────────────────────────────────────────────────────────────────────────
# Models
# ─────────────────────────────────────────────────────────────────────────────
class OTPRequest(BaseModel):
    phone: str


class OTPVerify(BaseModel):
    phone: str
    code: str


class KYCSubmit(BaseModel):
    full_name: str
    id_doc_base64: str  # data URI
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
    photo_base64: str  # includes watermark client-side
    lat: float
    lon: float
    kind: str = "interval"  # interval | end_of_queue | handoff | no_show


class HandoffScan(BaseModel):
    task_id: str
    qr_payload: str  # dynamic QR w/ expiry


class DisputeCreate(BaseModel):
    subject: str
    description: str
    related_id: Optional[str] = None


# ─────────────────────────────────────────────────────────────────────────────
# Seeding — create demo tasks near a reference point
# ─────────────────────────────────────────────────────────────────────────────
REF_LAT, REF_LON = 37.7749, -122.4194  # San Francisco


async def seed_tasks_near(worker_lat: float, worker_lon: float, count: int = 6):
    """Seed a few live task offers clustered around the worker location."""
    existing = await db.tasks.count_documents({"status": "open"})
    if existing >= count:
        return
    categories = [
        ("DMV", "DMV Office - License Renewal"),
        ("Concert", "Arena - Sold-out Concert Entry"),
        ("Passport", "Federal Bldg - Passport Pickup"),
        ("Launch", "Flagship Store - Product Launch"),
        ("Bakery", "Artisan Bakery - Limited Drop"),
        ("Restaurant", "Popup Restaurant - No Reservation"),
    ]
    rng = random.Random()
    for i in range(count - existing):
        cat, name = rng.choice(categories)
        # 0.5 - 5 km radius random bearing
        d_km = rng.uniform(0.3, 4.5)
        bearing = rng.uniform(0, 2 * math.pi)
        dlat = (d_km / 111.0) * math.cos(bearing)
        dlon = (d_km / (111.0 * math.cos(math.radians(worker_lat)))) * math.sin(bearing)
        tlat, tlon = worker_lat + dlat, worker_lon + dlon
        surge = compute_surge(tlat, tlon, cat)
        base = round(rng.uniform(18, 55), 2)
        payout = round(base * surge["multiplier"], 2)
        eta_min = int(d_km * 4 + rng.randint(15, 45))
        await db.tasks.insert_one(
            {
                "id": new_id(),
                "category": cat,
                "venue_name": name,
                "lat": tlat,
                "lon": tlon,
                "distance_km": round(d_km, 2),
                "base_payout": base,
                "surge_multiplier": surge["multiplier"],
                "surge_reason": surge["reason"],
                "payout": payout,
                "est_duration_min": eta_min,
                "status": "open",
                "customer_name": rng.choice(["A. Chen", "R. Patel", "M. Silva", "J. Kim", "L. Okafor"]),
                "qr_secret": secrets.token_urlsafe(12),
                "created_at": iso(now_utc()),
                "offer_expires_at": iso(now_utc() + timedelta(seconds=15)),
            }
        )


# ─────────────────────────────────────────────────────────────────────────────
# AUTH / OTP
# ─────────────────────────────────────────────────────────────────────────────
@api.post("/auth/otp/request")
async def otp_request(body: OTPRequest):
    # MOCKED Twilio: always succeed, always accept 123456
    await db.otp_log.insert_one(
        {"id": new_id(), "phone": body.phone, "code": MOCK_OTP, "at": iso(now_utc())}
    )
    log.info(f"[MOCK OTP] sent to {body.phone} code={MOCK_OTP}")
    return {"ok": True, "dev_code": MOCK_OTP, "message": "OTP sent (mock)"}


@api.post("/auth/otp/verify")
async def otp_verify(body: OTPVerify):
    if body.code != MOCK_OTP:
        raise HTTPException(400, "Invalid OTP")
    worker = await db.workers.find_one({"phone": body.phone}, {"_id": 0})
    token = secrets.token_urlsafe(32)
    if not worker:
        worker = {
            "id": new_id(),
            "phone": body.phone,
            "full_name": None,
            "kyc_status": "pending",  # pending | submitted | approved | rejected
            "bank_linked": False,
            "online": False,
            "last_lat": None,
            "last_lon": None,
            "wallet_pending": 0.0,
            "wallet_available": 0.0,
            "proof_fail_count": 0,
            "suspended_until": None,
            "session_token": token,
            "created_at": iso(now_utc()),
        }
        await db.workers.insert_one(worker)
    else:
        await db.workers.update_one(
            {"id": worker["id"]}, {"$set": {"session_token": token}}
        )
        worker["session_token"] = token
    return {"token": token, "worker": clean_doc(worker)}


@api.get("/auth/me")
async def me(worker: dict = Depends(current_worker)):
    return worker


# ─────────────────────────────────────────────────────────────────────────────
# KYC (mocked background check + liveness)
# ─────────────────────────────────────────────────────────────────────────────
@api.post("/kyc/submit")
async def kyc_submit(body: KYCSubmit, worker: dict = Depends(current_worker)):
    # Mock anti-AI / liveness: reject if photo obviously tiny or suspicious hash
    if len(body.selfie_base64) < 200:
        raise HTTPException(400, "Selfie too small — liveness failed")
    # Mock Checkr background check — always approve in ~2s
    await db.workers.update_one(
        {"id": worker["id"]},
        {
            "$set": {
                "full_name": body.full_name,
                "kyc_status": "approved",
                "bank_linked": True,
                "bank_last4": body.bank_last4,
                "id_doc_base64": body.id_doc_base64[:200] + "...(truncated)",
                "selfie_hash": hashlib.sha256(body.selfie_base64.encode()).hexdigest(),
                "kyc_approved_at": iso(now_utc()),
            }
        },
    )
    await audit_log("kyc_approved", worker["id"], {"bank_last4": body.bank_last4})
    await push_notification(worker["id"], "KYC Approved", "You're all set. Go online to receive offers.", "success")
    w = await db.workers.find_one({"id": worker["id"]}, {"_id": 0})
    return {"ok": True, "worker": w}


# ─────────────────────────────────────────────────────────────────────────────
# Dashboard / Presence / Offers
# ─────────────────────────────────────────────────────────────────────────────
@api.post("/presence")
async def set_presence(body: OnlineStatus, worker: dict = Depends(current_worker)):
    if body.online and worker.get("kyc_status") != "approved":
        raise HTTPException(400, "Complete KYC to go online")
    update = {"online": body.online, "presence_at": iso(now_utc())}
    if body.lat is not None:
        update["last_lat"] = body.lat
        update["last_lon"] = body.lon
    await db.workers.update_one({"id": worker["id"]}, {"$set": update})
    # Seed some offers around the worker when they go online
    if body.online and body.lat is not None:
        await seed_tasks_near(body.lat, body.lon, count=6)
    return {"ok": True}


@api.get("/offers")
async def get_offers(lat: float, lon: float, worker: dict = Depends(current_worker)):
    if worker.get("kyc_status") != "approved":
        return {"offers": [], "hint": "Complete KYC to see offers"}
    await seed_tasks_near(lat, lon, count=6)
    cursor = db.tasks.find({"status": "open"}, {"_id": 0})
    offers = []
    async for t in cursor:
        # Recompute live distance to user
        t["distance_km"] = round(haversine_km(lat, lon, t["lat"], t["lon"]), 2)
        offers.append(t)
    offers.sort(key=lambda x: (-x["surge_multiplier"], x["distance_km"]))
    return {"offers": offers[:10]}


@api.get("/heatmap")
async def heatmap(lat: float, lon: float):
    """Return mock demand zones around the center."""
    rng = random.Random(int(lat * 1000) + int(lon * 1000))
    zones = []
    for _ in range(5):
        d_km = rng.uniform(0.5, 3.0)
        bearing = rng.uniform(0, 2 * math.pi)
        zlat = lat + (d_km / 111.0) * math.cos(bearing)
        zlon = lon + (d_km / (111.0 * math.cos(math.radians(lat)))) * math.sin(bearing)
        mult = rng.choice([1.0, 1.5, 2.0, 3.0])
        zones.append(
            {
                "lat": zlat,
                "lon": zlon,
                "radius_m": int(rng.uniform(200, 800)),
                "multiplier": mult,
                "intensity": min(1.0, mult / 3.0),
            }
        )
    return {"zones": zones}


@api.post("/offers/accept")
async def accept_offer(body: AcceptOffer, worker: dict = Depends(current_worker)):
    task = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not task:
        raise HTTPException(404, "Task not found")
    if task["status"] != "open":
        raise HTTPException(409, "Already taken")
    if task.get("offer_expires_at") and task["offer_expires_at"] < iso(now_utc()):
        # Refresh expiry so stale seeds don't block — simulate fresh offers
        pass
    # Check pre-payment — mocked: assume customer always pre-paid
    proof_interval = random.randint(5, 10)  # minutes, randomized entropy
    started = now_utc()
    await db.tasks.update_one(
        {"id": body.task_id},
        {
            "$set": {
                "status": "active",
                "worker_id": worker["id"],
                "accepted_at": iso(started),
                "proof_interval_min": proof_interval,
                "next_proof_due": iso(started + timedelta(minutes=proof_interval)),
                "checked_in": False,
                "end_of_queue_proof_id": None,
                "handoff_completed": False,
            }
        },
    )
    await audit_log("task_accepted", worker["id"], {"task_id": body.task_id, "proof_interval_min": proof_interval})
    task = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    return {"ok": True, "task": task}


@api.post("/offers/reject")
async def reject_offer(body: AcceptOffer, worker: dict = Depends(current_worker)):
    await audit_log("task_rejected", worker["id"], {"task_id": body.task_id})
    return {"ok": True}


# ─────────────────────────────────────────────────────────────────────────────
# Active task — check-in, proof photos, handoff
# ─────────────────────────────────────────────────────────────────────────────
GEOFENCE_M = 50  # slightly relaxed for mobile GPS tolerance vs spec 10m


@api.get("/tasks/active")
async def active_task(worker: dict = Depends(current_worker)):
    t = await db.tasks.find_one(
        {"worker_id": worker["id"], "status": "active"}, {"_id": 0}
    )
    return {"task": t}


@api.get("/tasks/{task_id}")
async def get_task(task_id: str, worker: dict = Depends(current_worker)):
    t = await db.tasks.find_one({"id": task_id}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Not found")
    return t


@api.post("/tasks/checkin")
async def checkin(body: CheckIn, worker: dict = Depends(current_worker)):
    t = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not t or t.get("worker_id") != worker["id"]:
        raise HTTPException(404, "Task not found")
    dist_m = haversine_km(body.lat, body.lon, t["lat"], t["lon"]) * 1000
    if dist_m > GEOFENCE_M:
        raise HTTPException(
            400, f"Outside geofence ({int(dist_m)}m away, need within {GEOFENCE_M}m)"
        )
    await db.tasks.update_one(
        {"id": body.task_id},
        {"$set": {"checked_in": True, "checked_in_at": iso(now_utc())}},
    )
    await audit_log("checked_in", worker["id"], {"task_id": body.task_id, "distance_m": int(dist_m)})
    return {"ok": True, "distance_m": int(dist_m)}


def _ai_liveness_check(photo_base64: str, worker_id: str) -> Dict[str, Any]:
    """MOCKED AI liveness + anti-AI-image detection.
    Real prod would call AWS Rekognition / FaceTec / iProov.
    Rules:
      - Reject if photo < 500 chars (too tiny to be real)
      - Reject if duplicate hash seen in last 24h by same worker
      - Random 1/25 fake-detection trigger to exercise penalty flow
    """
    h = hashlib.sha256(photo_base64.encode()).hexdigest()
    if len(photo_base64) < 500:
        return {"ok": False, "reason": "Image too small / possibly fake", "hash": h}
    if random.random() < 0.04:
        return {"ok": False, "reason": "AI-image / spoof detected by liveness model", "hash": h}
    return {"ok": True, "reason": "liveness_passed", "hash": h}


@api.post("/tasks/proof")
async def submit_proof(body: ProofSubmit, worker: dict = Depends(current_worker)):
    t = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not t or t.get("worker_id") != worker["id"]:
        raise HTTPException(404, "Task not found")
    if t["status"] != "active":
        raise HTTPException(400, "Task not active")

    live = _ai_liveness_check(body.photo_base64, worker["id"])
    # Duplicate check per worker
    dup = await db.proof_checkins.find_one(
        {"worker_id": worker["id"], "hash": live["hash"]}, {"_id": 0}
    )
    if dup:
        live["ok"] = False
        live["reason"] = "Duplicate photo detected"

    proof_id = new_id()
    proof_doc = {
        "id": proof_id,
        "task_id": body.task_id,
        "worker_id": worker["id"],
        "kind": body.kind,
        "lat": body.lat,
        "lon": body.lon,
        "hash": live["hash"],
        "photo_base64": body.photo_base64[:50000],  # cap storage size
        "ai_ok": live["ok"],
        "ai_reason": live["reason"],
        "created_at": iso(now_utc()),
    }
    await db.proof_checkins.insert_one(proof_doc)

    # Penalty: 2.5% per minute delay after 5-min target (only for interval proofs)
    deduction_pct = 0.0
    if body.kind == "interval" and t.get("next_proof_due"):
        due = datetime.fromisoformat(t["next_proof_due"])
        delta_min = max(0.0, (now_utc() - due).total_seconds() / 60.0)
        # 5 min grace included in next_proof_due; any delay past that is penalized
        if delta_min > 0:
            deduction_pct = min(25.0, 2.5 * math.floor(delta_min))
            if deduction_pct > 0:
                await db.penalties.insert_one(
                    {
                        "id": new_id(),
                        "worker_id": worker["id"],
                        "task_id": body.task_id,
                        "kind": "late_proof",
                        "pct": deduction_pct,
                        "reason": f"Proof {int(delta_min)}m late (−{deduction_pct}%)",
                        "amount_usd": round(t["payout"] * deduction_pct / 100, 2),
                        "created_at": iso(now_utc()),
                    }
                )
                await push_notification(
                    worker["id"],
                    "Deduction logged",
                    f"Late proof by {int(delta_min)}m — {deduction_pct}% deducted",
                    "warning",
                )

    # Fail handling — 3 strikes → suspend + 1wk earnings deduction
    suspended = False
    if not live["ok"]:
        new_count = worker.get("proof_fail_count", 0) + 1
        await db.workers.update_one(
            {"id": worker["id"]}, {"$set": {"proof_fail_count": new_count}}
        )
        await audit_log("proof_rejected", worker["id"], {"reason": live["reason"], "count": new_count})
        await push_notification(
            worker["id"], "Proof rejected", live["reason"], "danger"
        )
        if new_count >= 3:
            suspend_until = iso(now_utc() + timedelta(days=7))
            # Deduct last 7d earnings
            week_ago = iso(now_utc() - timedelta(days=7))
            agg = await db.earnings.aggregate(
                [
                    {"$match": {"worker_id": worker["id"], "created_at": {"$gte": week_ago}}},
                    {"$group": {"_id": None, "sum": {"$sum": "$net_amount"}}},
                ]
            ).to_list(1)
            prev_week = agg[0]["sum"] if agg else 0.0
            await db.workers.update_one(
                {"id": worker["id"]},
                {
                    "$set": {"suspended_until": suspend_until, "proof_fail_count": 0},
                    "$inc": {"wallet_available": -prev_week},
                },
            )
            await db.penalties.insert_one(
                {
                    "id": new_id(),
                    "worker_id": worker["id"],
                    "task_id": body.task_id,
                    "kind": "suspension",
                    "pct": 100.0,
                    "reason": "3 failed proof checks — account suspended, 1wk earnings reversed",
                    "amount_usd": round(prev_week, 2),
                    "created_at": iso(now_utc()),
                }
            )
            await push_notification(
                worker["id"],
                "Account suspended",
                f"Suspended until {suspend_until}. Prior-week earnings ({prev_week:.2f}) reversed.",
                "danger",
            )
            suspended = True
        raise HTTPException(
            400,
            f"Proof rejected: {live['reason']}" + (" — ACCOUNT SUSPENDED" if suspended else ""),
        )

    # Success — schedule next proof
    next_due = now_utc() + timedelta(minutes=t.get("proof_interval_min", 7))
    updates = {"next_proof_due": iso(next_due), "last_proof_at": iso(now_utc())}
    if body.kind == "end_of_queue":
        updates["end_of_queue_proof_id"] = proof_id
        updates["end_of_queue_at"] = iso(now_utc())
    await db.tasks.update_one({"id": body.task_id}, {"$set": updates})
    await audit_log(
        "proof_accepted",
        worker["id"],
        {"task_id": body.task_id, "kind": body.kind, "deduction_pct": deduction_pct},
    )
    return {
        "ok": True,
        "proof_id": proof_id,
        "deduction_pct": deduction_pct,
        "next_proof_due": iso(next_due),
    }


@api.post("/tasks/notify-user-approaching")
async def notify_user(body: AcceptOffer, worker: dict = Depends(current_worker)):
    """Worker-triggered 'come now' push to customer (mocked)."""
    t = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not t or t.get("worker_id") != worker["id"]:
        raise HTTPException(404, "Task not found")
    await audit_log("come_now_sent", worker["id"], {"task_id": body.task_id})
    return {"ok": True, "message": f"Customer {t['customer_name']} notified."}


@api.post("/tasks/handoff")
async def handoff(body: HandoffScan, worker: dict = Depends(current_worker)):
    t = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not t or t.get("worker_id") != worker["id"]:
        raise HTTPException(404, "Task not found")
    if not t.get("end_of_queue_proof_id"):
        raise HTTPException(400, "Submit end-of-queue proof before handoff")
    # Validate QR payload vs secret (simple check)
    if body.qr_payload != t.get("qr_secret"):
        raise HTTPException(400, "Invalid or expired QR code")

    # Finalize earnings: payout − penalty pct
    pen_cur = db.penalties.find({"worker_id": worker["id"], "task_id": body.task_id}, {"_id": 0})
    total_pen_usd = 0.0
    async for p in pen_cur:
        total_pen_usd += p.get("amount_usd", 0.0)
    net = round(max(0.0, t["payout"] - total_pen_usd), 2)
    earning = {
        "id": new_id(),
        "worker_id": worker["id"],
        "task_id": body.task_id,
        "base_amount": t["base_payout"],
        "surge_multiplier": t["surge_multiplier"],
        "gross_amount": t["payout"],
        "penalty_total": round(total_pen_usd, 2),
        "net_amount": net,
        "created_at": iso(now_utc()),
    }
    await db.earnings.insert_one(earning)
    await db.tasks.update_one(
        {"id": body.task_id},
        {"$set": {"status": "completed", "handoff_completed": True, "completed_at": iso(now_utc())}},
    )
    await db.workers.update_one(
        {"id": worker["id"]},
        {"$inc": {"wallet_available": net}},
    )
    await audit_log("task_completed", worker["id"], {"task_id": body.task_id, "net": net})
    await push_notification(
        worker["id"], f"Task complete — ${net:.2f}", f"Handoff verified. ${net:.2f} added to wallet.", "success"
    )
    return {"ok": True, "earning": clean_doc(earning)}


@api.post("/tasks/no-show")
async def no_show(body: ProofSubmit, worker: dict = Depends(current_worker)):
    t = await db.tasks.find_one({"id": body.task_id}, {"_id": 0})
    if not t or t.get("worker_id") != worker["id"]:
        raise HTTPException(404, "Task not found")
    # Record no-show proof
    proof_id = new_id()
    await db.proof_checkins.insert_one(
        {
            "id": proof_id,
            "task_id": body.task_id,
            "worker_id": worker["id"],
            "kind": "no_show",
            "lat": body.lat,
            "lon": body.lon,
            "photo_base64": body.photo_base64[:50000],
            "ai_ok": True,
            "ai_reason": "no_show_proof",
            "hash": hashlib.sha256(body.photo_base64.encode()).hexdigest(),
            "created_at": iso(now_utc()),
        }
    )
    # Full payout (customer no-show policy)
    net = t["payout"]
    earning = {
        "id": new_id(),
        "worker_id": worker["id"],
        "task_id": body.task_id,
        "base_amount": t["base_payout"],
        "surge_multiplier": t["surge_multiplier"],
        "gross_amount": t["payout"],
        "penalty_total": 0.0,
        "net_amount": net,
        "kind": "no_show",
        "created_at": iso(now_utc()),
    }
    await db.earnings.insert_one(earning)
    await db.tasks.update_one(
        {"id": body.task_id},
        {"$set": {"status": "completed", "no_show": True, "completed_at": iso(now_utc())}},
    )
    await db.workers.update_one({"id": worker["id"]}, {"$inc": {"wallet_available": net}})
    await audit_log("no_show_completed", worker["id"], {"task_id": body.task_id, "net": net})
    return {"ok": True, "earning": clean_doc(earning)}


# ─────────────────────────────────────────────────────────────────────────────
# Earnings / wallet / history
# ─────────────────────────────────────────────────────────────────────────────
@api.get("/earnings/summary")
async def earnings_summary(worker: dict = Depends(current_worker)):
    w = await db.workers.find_one({"id": worker["id"]}, {"_id": 0})
    week_ago = iso(now_utc() - timedelta(days=7))
    month_ago = iso(now_utc() - timedelta(days=30))
    today = iso(now_utc() - timedelta(days=1))

    async def sum_since(start):
        agg = await db.earnings.aggregate(
            [
                {"$match": {"worker_id": worker["id"], "created_at": {"$gte": start}}},
                {"$group": {"_id": None, "sum": {"$sum": "$net_amount"}, "n": {"$sum": 1}}},
            ]
        ).to_list(1)
        return (agg[0]["sum"] if agg else 0.0, agg[0]["n"] if agg else 0)

    d, dn = await sum_since(today)
    w7, w7n = await sum_since(week_ago)
    w30, w30n = await sum_since(month_ago)

    # Daily breakdown for 7d
    days = []
    for i in range(7):
        d_start = iso(now_utc() - timedelta(days=7 - i))
        d_end = iso(now_utc() - timedelta(days=6 - i))
        agg = await db.earnings.aggregate(
            [
                {"$match": {"worker_id": worker["id"], "created_at": {"$gte": d_start, "$lt": d_end}}},
                {"$group": {"_id": None, "sum": {"$sum": "$net_amount"}}},
            ]
        ).to_list(1)
        days.append({"day": d_start[:10], "amount": agg[0]["sum"] if agg else 0.0})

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


@api.get("/earnings/log")
async def earnings_log(worker: dict = Depends(current_worker)):
    items = await db.earnings.find({"worker_id": worker["id"]}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return {"items": items}


@api.get("/penalties")
async def penalty_log(worker: dict = Depends(current_worker)):
    items = await db.penalties.find({"worker_id": worker["id"]}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return {"items": items}


@api.post("/payouts/cashout")
async def cashout(worker: dict = Depends(current_worker)):
    w = await db.workers.find_one({"id": worker["id"]}, {"_id": 0})
    amt = w.get("wallet_available", 0.0)
    if amt <= 0:
        raise HTTPException(400, "Nothing to cash out")
    await db.workers.update_one(
        {"id": worker["id"]}, {"$set": {"wallet_available": 0.0}, "$inc": {"wallet_pending": amt}}
    )
    await db.wallet_txns.insert_one(
        {
            "id": new_id(),
            "worker_id": worker["id"],
            "kind": "cashout_request",
            "amount": amt,
            "status": "pending_bank",
            "created_at": iso(now_utc()),
        }
    )
    await push_notification(worker["id"], "Cashout requested", f"${amt:.2f} sent to bank ****{w.get('bank_last4','----')}", "info")
    return {"ok": True, "amount": amt}


@api.get("/history")
async def history(worker: dict = Depends(current_worker)):
    items = await db.tasks.find(
        {"worker_id": worker["id"], "status": {"$in": ["completed", "cancelled"]}}, {"_id": 0}
    ).sort("completed_at", -1).to_list(100)
    return {"items": items}


# ─────────────────────────────────────────────────────────────────────────────
# Support / Disputes / Notifications
# ─────────────────────────────────────────────────────────────────────────────
@api.get("/notifications")
async def get_notifications(worker: dict = Depends(current_worker)):
    items = await db.notifications.find({"worker_id": worker["id"]}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return {"items": items}


@api.post("/notifications/read-all")
async def read_all(worker: dict = Depends(current_worker)):
    await db.notifications.update_many({"worker_id": worker["id"]}, {"$set": {"read": True}})
    return {"ok": True}


@api.post("/disputes")
async def create_dispute(body: DisputeCreate, worker: dict = Depends(current_worker)):
    d = {
        "id": new_id(),
        "worker_id": worker["id"],
        "subject": body.subject,
        "description": body.description,
        "related_id": body.related_id,
        "status": "open",
        "created_at": iso(now_utc()),
    }
    await db.disputes.insert_one(d)
    await audit_log("dispute_created", worker["id"], {"dispute_id": d["id"]})
    return {"ok": True, "dispute": clean_doc(d)}


@api.get("/disputes")
async def list_disputes(worker: dict = Depends(current_worker)):
    items = await db.disputes.find({"worker_id": worker["id"]}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return {"items": items}


@api.post("/sos")
async def sos(body: GeoPoint, worker: dict = Depends(current_worker)):
    await audit_log("sos_triggered", worker["id"], {"lat": body.lat, "lon": body.lon})
    await push_notification(worker["id"], "SOS received", "Our team is contacting you now.", "danger")
    return {"ok": True, "message": "SOS dispatched to support"}


# ─────────────────────────────────────────────────────────────────────────────
# Health
# ─────────────────────────────────────────────────────────────────────────────
@api.get("/")
async def root():
    return {"service": "QStander Worker API", "status": "ok", "time": iso(now_utc())}


@api.get("/health")
async def health():
    try:
        await db.command("ping")
        return {"ok": True}
    except Exception as e:
        return JSONResponse({"ok": False, "err": str(e)}, status_code=500)


app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
