"""
Queue Hero - Backend API
On-demand queue-standing platform - User App backend
"""
from dotenv import load_dotenv
from pathlib import Path
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

import os
import uuid
import random
import string
import logging
import asyncio
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Literal

import jwt
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request, Header
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field

# =============================
# Config
# =============================
MONGO_URL = os.environ['MONGO_URL']
DB_NAME = os.environ['DB_NAME']
JWT_SECRET = os.environ['JWT_SECRET']
MOCK_OTP = os.environ.get('MOCK_OTP', '123456')
JWT_ALGO = "HS256"
PRICE_PER_MIN = 5  # INR per minute
WALLET_MIN_BALANCE = 500  # INR
EXTENSION_BUFFER_RATIO = 0.2  # extra buffer locked for extensions

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger("queue-hero")

app = FastAPI(title="Queue Hero API")
api = APIRouter(prefix="/api")

# =============================
# Utilities
# =============================
def now_utc() -> datetime:
    return datetime.now(timezone.utc)

def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()

def new_id() -> str:
    return str(uuid.uuid4())

def create_token(user_id: str, phone: str) -> str:
    payload = {
        "sub": user_id,
        "phone": phone,
        "exp": now_utc() + timedelta(days=30),
        "iat": now_utc(),
        "type": "access",
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)

async def get_current_user(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing token")
    token = authorization[7:]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user

def clean(doc: dict) -> dict:
    """Strip _id from mongo docs."""
    if doc is None:
        return None
    doc.pop("_id", None)
    return doc

def rotating_qr_token(booking_id: str) -> str:
    """Generate rotating token that changes every 3 min."""
    window = int(now_utc().timestamp() // 180)  # 3 min windows
    raw = f"{booking_id}:{window}:{JWT_SECRET}"
    import hashlib
    return hashlib.sha256(raw.encode()).hexdigest()[:16].upper()

# =============================
# Models
# =============================
class SendOTPRequest(BaseModel):
    phone: str
    country_code: str = "+91"

class VerifyOTPRequest(BaseModel):
    phone: str
    country_code: str = "+91"
    otp: str
    accepted_terms: bool = True

class UserUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None

class WalletTopUpRequest(BaseModel):
    amount: float
    method: str = "card"  # card, upi, netbanking

class BookingCreate(BaseModel):
    stander_id: str
    destination_name: str
    destination_address: str
    destination_lat: float
    destination_lng: float
    category: str  # Restaurant, Government, Event, Product Launch, Other
    duration_minutes: int  # 30, 60, or custom
    instructions: Optional[str] = ""
    prompt_people_thresholds: List[int] = [10, 5, 1]

class ExtensionRequest(BaseModel):
    extra_minutes: int = 30

class ReviewRequest(BaseModel):
    rating: int  # 1-5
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

# =============================
# Seed: Standers & Categories
# =============================
CATEGORIES = [
    {"id": "restaurant", "name": "Restaurant", "icon": "utensils", "color": "#FF9500"},
    {"id": "government", "name": "Government", "icon": "landmark", "color": "#007AFF"},
    {"id": "event", "name": "Event", "icon": "ticket", "color": "#FF453A"},
    {"id": "product_launch", "name": "Product Launch", "icon": "shopping-bag", "color": "#32D74B"},
    {"id": "other", "name": "Other", "icon": "map-pin", "color": "#A1A1AA"},
]

SEED_STANDERS = [
    {"id": "s_arjun", "name": "Arjun M.", "rating": 4.9, "total_jobs": 287, "avatar": "https://i.pravatar.cc/150?img=12", "lat_offset": 0.004, "lng_offset": 0.003, "badges": ["Top Rated", "Quick"]},
    {"id": "s_priya", "name": "Priya S.", "rating": 4.8, "total_jobs": 156, "avatar": "https://i.pravatar.cc/150?img=47", "lat_offset": -0.002, "lng_offset": 0.005, "badges": ["Verified"]},
    {"id": "s_rahul", "name": "Rahul K.", "rating": 5.0, "total_jobs": 412, "avatar": "https://i.pravatar.cc/150?img=33", "lat_offset": 0.006, "lng_offset": -0.002, "badges": ["Elite", "Top Rated"]},
    {"id": "s_anjali", "name": "Anjali T.", "rating": 4.7, "total_jobs": 98, "avatar": "https://i.pravatar.cc/150?img=45", "lat_offset": -0.005, "lng_offset": -0.003, "badges": ["Verified"]},
    {"id": "s_vikram", "name": "Vikram P.", "rating": 4.9, "total_jobs": 324, "avatar": "https://i.pravatar.cc/150?img=15", "lat_offset": 0.003, "lng_offset": -0.005, "badges": ["Top Rated"]},
    {"id": "s_neha", "name": "Neha R.", "rating": 4.85, "total_jobs": 201, "avatar": "https://i.pravatar.cc/150?img=49", "lat_offset": -0.003, "lng_offset": 0.002, "badges": ["Verified", "Quick"]},
]

# Photo proof URLs for simulation (Pexels)
PROOF_IMAGES = {
    "arrived": [
        "https://images.pexels.com/photos/2856023/pexels-photo-2856023.jpeg?auto=compress&cs=tinysrgb&w=800",
        "https://images.pexels.com/photos/12608637/pexels-photo-12608637.jpeg?auto=compress&cs=tinysrgb&w=800",
    ],
    "in_line": [
        "https://images.pexels.com/photos/3278364/pexels-photo-3278364.jpeg?auto=compress&cs=tinysrgb&w=800",
        "https://images.pexels.com/photos/375889/pexels-photo-375889.jpeg?auto=compress&cs=tinysrgb&w=800",
    ],
    "nearing_front": [
        "https://images.pexels.com/photos/1267320/pexels-photo-1267320.jpeg?auto=compress&cs=tinysrgb&w=800",
    ],
}

# =============================
# Startup
# =============================
@app.on_event("startup")
async def startup():
    await db.users.create_index("phone", unique=True)
    await db.bookings.create_index("user_id")
    await db.bookings.create_index("status")
    await db.transactions.create_index("user_id")
    await db.notifications.create_index("user_id")
    await db.messages.create_index("booking_id")
    await db.timeline.create_index("booking_id")
    logger.info("Indexes ready")

@app.on_event("shutdown")
async def shutdown():
    client.close()

# =============================
# Health
# =============================
@api.get("/")
async def root():
    return {"service": "Queue Hero API", "status": "ok", "time": iso(now_utc())}

# =============================
# Auth
# =============================
@api.post("/auth/send-otp")
async def send_otp(req: SendOTPRequest):
    # Mock: always succeeds. In prod, invoke Twilio here.
    full_phone = f"{req.country_code}{req.phone}"
    logger.info(f"[MOCK OTP] Sending {MOCK_OTP} to {full_phone}")
    return {"success": True, "message": f"OTP sent to {full_phone}", "hint_dev": f"Use {MOCK_OTP} for testing"}

@api.post("/auth/verify-otp")
async def verify_otp(req: VerifyOTPRequest):
    if req.otp != MOCK_OTP and len(req.otp) != 6:
        raise HTTPException(status_code=400, detail="Invalid OTP")
    # Accept MOCK_OTP or any 6-digit for flexibility
    if req.otp != MOCK_OTP and not req.otp.isdigit():
        raise HTTPException(status_code=400, detail="Invalid OTP format")
    if not req.accepted_terms:
        raise HTTPException(status_code=400, detail="Terms must be accepted")

    full_phone = f"{req.country_code}{req.phone}"
    existing = await db.users.find_one({"phone": full_phone}, {"_id": 0})
    if existing:
        token = create_token(existing["id"], full_phone)
        return {"token": token, "user": existing, "is_new": False}

    user = {
        "id": new_id(),
        "phone": full_phone,
        "country_code": req.country_code,
        "name": "",
        "email": "",
        "wallet_balance": 0.0,
        "wallet_locked": 0.0,  # funds locked in active bookings
        "has_payment_method": False,
        "created_at": iso(now_utc()),
        "accepted_terms_at": iso(now_utc()),
    }
    await db.users.insert_one(user)
    user.pop("_id", None)
    token = create_token(user["id"], full_phone)
    return {"token": token, "user": user, "is_new": True}

@api.get("/auth/me")
async def me(current=Depends(get_current_user)):
    return current

@api.patch("/auth/me")
async def update_me(body: UserUpdate, current=Depends(get_current_user)):
    updates = {k: v for k, v in body.dict().items() if v is not None}
    if updates:
        await db.users.update_one({"id": current["id"]}, {"$set": updates})
    user = await db.users.find_one({"id": current["id"]}, {"_id": 0})
    return user

# =============================
# Wallet
# =============================
@api.get("/wallet")
async def get_wallet(current=Depends(get_current_user)):
    user = await db.users.find_one({"id": current["id"]}, {"_id": 0})
    return {
        "balance": user.get("wallet_balance", 0),
        "locked": user.get("wallet_locked", 0),
        "available": user.get("wallet_balance", 0) - user.get("wallet_locked", 0),
        "min_balance_required": WALLET_MIN_BALANCE,
        "has_payment_method": user.get("has_payment_method", False),
        "currency": "INR",
        "is_withdrawable": False,
    }

@api.post("/wallet/topup")
async def wallet_topup(req: WalletTopUpRequest, current=Depends(get_current_user)):
    if req.amount < 100:
        raise HTTPException(status_code=400, detail="Minimum top-up is ₹100")
    if req.amount > 50000:
        raise HTTPException(status_code=400, detail="Maximum top-up is ₹50,000")

    # MOCK: simulate successful payment gateway response
    await db.users.update_one(
        {"id": current["id"]},
        {"$inc": {"wallet_balance": req.amount}, "$set": {"has_payment_method": True}}
    )
    txn = {
        "id": new_id(),
        "user_id": current["id"],
        "type": "topup",
        "amount": req.amount,
        "method": req.method,
        "status": "success",
        "description": f"Wallet top-up via {req.method}",
        "created_at": iso(now_utc()),
    }
    await db.transactions.insert_one(txn)
    txn.pop("_id", None)

    await _push_notification(current["id"], "Wallet Topped Up", f"₹{req.amount:.0f} added to your wallet.", "wallet")

    return {"success": True, "transaction": txn}

@api.get("/wallet/transactions")
async def get_transactions(current=Depends(get_current_user)):
    txns = await db.transactions.find({"user_id": current["id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return txns

# =============================
# Categories & Standers
# =============================
@api.get("/categories")
async def get_categories():
    return CATEGORIES

@api.get("/standers/nearby")
async def standers_nearby(lat: float = 12.9716, lng: float = 77.5946, current=Depends(get_current_user)):
    # Seed standers at offsets relative to provided location
    out = []
    for s in SEED_STANDERS:
        out.append({
            "id": s["id"],
            "name": s["name"],
            "rating": s["rating"],
            "total_jobs": s["total_jobs"],
            "avatar": s["avatar"],
            "lat": lat + s["lat_offset"],
            "lng": lng + s["lng_offset"],
            "badges": s["badges"],
            "eta_minutes": random.randint(5, 15),
            "price_per_min": PRICE_PER_MIN,
            "available": True,
        })
    return out

@api.get("/standers/{stander_id}")
async def get_stander(stander_id: str, current=Depends(get_current_user)):
    s = next((x for x in SEED_STANDERS if x["id"] == stander_id), None)
    if not s:
        raise HTTPException(status_code=404, detail="Stander not found")
    return {
        "id": s["id"],
        "name": s["name"],
        "rating": s["rating"],
        "total_jobs": s["total_jobs"],
        "avatar": s["avatar"],
        "badges": s["badges"],
        "price_per_min": PRICE_PER_MIN,
        "bio": "Professional queue stander with verified track record.",
    }

@api.get("/destinations/search")
async def search_destinations(q: str = "", current=Depends(get_current_user)):
    # Mock destinations
    presets = [
        {"name": "Taj Mahal Palace", "address": "Apollo Bunder, Colaba, Mumbai", "lat": 18.9217, "lng": 72.8332, "category": "restaurant"},
        {"name": "Passport Seva Kendra", "address": "Lower Parel, Mumbai", "lat": 19.0058, "lng": 72.8304, "category": "government"},
        {"name": "Apple BKC Store", "address": "Bandra Kurla Complex", "lat": 19.0607, "lng": 72.8697, "category": "product_launch"},
        {"name": "Regional Transport Office", "address": "Andheri East, Mumbai", "lat": 19.1136, "lng": 72.8697, "category": "government"},
        {"name": "Bombay High Court", "address": "Fort, Mumbai", "lat": 18.9297, "lng": 72.8305, "category": "government"},
        {"name": "Trishna Restaurant", "address": "Kala Ghoda, Mumbai", "lat": 18.9282, "lng": 72.8319, "category": "restaurant"},
        {"name": "Wankhede Stadium", "address": "Churchgate, Mumbai", "lat": 18.9389, "lng": 72.8258, "category": "event"},
        {"name": "Aadhaar Enrollment Center", "address": "Dadar West, Mumbai", "lat": 19.0176, "lng": 72.8421, "category": "government"},
    ]
    if q:
        ql = q.lower()
        return [p for p in presets if ql in p["name"].lower() or ql in p["address"].lower()]
    return presets

# =============================
# Bookings
# =============================
@api.post("/bookings/estimate")
async def estimate_booking(body: BookingCreate, current=Depends(get_current_user)):
    base = body.duration_minutes * PRICE_PER_MIN
    buffer = int(base * EXTENSION_BUFFER_RATIO)
    total = base + buffer
    return {
        "duration_minutes": body.duration_minutes,
        "price_per_min": PRICE_PER_MIN,
        "base_fare": base,
        "extension_buffer": buffer,
        "total_lock_amount": total,
        "currency": "INR",
    }

@api.post("/bookings")
async def create_booking(body: BookingCreate, current=Depends(get_current_user)):
    user = await db.users.find_one({"id": current["id"]}, {"_id": 0})

    base = body.duration_minutes * PRICE_PER_MIN
    buffer = int(base * EXTENSION_BUFFER_RATIO)
    total_lock = base + buffer

    available = user.get("wallet_balance", 0) - user.get("wallet_locked", 0)

    if user.get("wallet_balance", 0) < WALLET_MIN_BALANCE:
        raise HTTPException(status_code=400, detail=f"Minimum wallet balance of ₹{WALLET_MIN_BALANCE} required. Please top up.")
    if available < total_lock:
        raise HTTPException(status_code=400, detail=f"Insufficient balance. Need ₹{total_lock}, available ₹{available}.")

    stander = next((s for s in SEED_STANDERS if s["id"] == body.stander_id), None)
    if not stander:
        raise HTTPException(status_code=404, detail="Stander not found")

    booking_id = new_id()
    start_time = now_utc()
    booking = {
        "id": booking_id,
        "user_id": current["id"],
        "stander_id": body.stander_id,
        "stander_name": stander["name"],
        "stander_avatar": stander["avatar"],
        "stander_rating": stander["rating"],
        "destination_name": body.destination_name,
        "destination_address": body.destination_address,
        "destination_lat": body.destination_lat,
        "destination_lng": body.destination_lng,
        "category": body.category,
        "duration_minutes": body.duration_minutes,
        "instructions": body.instructions,
        "prompt_thresholds": body.prompt_people_thresholds,
        "price_per_min": PRICE_PER_MIN,
        "base_fare": base,
        "extension_buffer": buffer,
        "locked_amount": total_lock,
        "total_paid": 0,
        "status": "dispatched",  # dispatched -> arrived -> in_line -> nearing_front -> handoff_ready -> completed / cancelled
        "created_at": iso(start_time),
        "started_at": iso(start_time),
        "expires_at": iso(start_time + timedelta(minutes=body.duration_minutes)),
        "ended_at": None,
        "current_people_ahead": random.randint(25, 45),
        "extensions": [],
        "reviewed": False,
    }
    await db.bookings.insert_one(booking)

    # Lock funds
    await db.users.update_one({"id": current["id"]}, {"$inc": {"wallet_locked": total_lock}})

    # Transaction record
    txn = {
        "id": new_id(),
        "user_id": current["id"],
        "type": "booking_lock",
        "amount": -total_lock,
        "booking_id": booking_id,
        "status": "locked",
        "description": f"Locked for booking at {body.destination_name}",
        "created_at": iso(now_utc()),
    }
    await db.transactions.insert_one(txn)

    # Initial timeline entry
    await _add_timeline(booking_id, "dispatched", f"{stander['name']} has been dispatched to {body.destination_name}.", photo_url=None)

    await _push_notification(
        current["id"],
        "Booking Confirmed",
        f"{stander['name']} is on the way to {body.destination_name}.",
        "booking",
        booking_id=booking_id
    )

    booking.pop("_id", None)
    return booking

@api.get("/bookings")
async def list_bookings(status: Optional[str] = None, current=Depends(get_current_user)):
    q = {"user_id": current["id"]}
    if status:
        if status == "active":
            q["status"] = {"$in": ["dispatched", "arrived", "in_line", "nearing_front", "handoff_ready"]}
        else:
            q["status"] = status
    items = await db.bookings.find(q, {"_id": 0}).sort("created_at", -1).to_list(200)
    return items

@api.get("/bookings/{booking_id}")
async def get_booking(booking_id: str, current=Depends(get_current_user)):
    b = await db.bookings.find_one({"id": booking_id, "user_id": current["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found")
    return b

@api.get("/bookings/{booking_id}/timeline")
async def get_timeline(booking_id: str, current=Depends(get_current_user)):
    b = await db.bookings.find_one({"id": booking_id, "user_id": current["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found")
    entries = await db.timeline.find({"booking_id": booking_id}, {"_id": 0}).sort("created_at", 1).to_list(200)
    return entries

@api.get("/bookings/{booking_id}/qr")
async def get_qr(booking_id: str, current=Depends(get_current_user)):
    b = await db.bookings.find_one({"id": booking_id, "user_id": current["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found")
    code = rotating_qr_token(booking_id)
    # Expiry = next 3-min boundary
    now_s = now_utc().timestamp()
    next_boundary = (int(now_s // 180) + 1) * 180
    expires_in = int(next_boundary - now_s)
    return {
        "booking_id": booking_id,
        "qr_code": code,
        "qr_payload": f"QH|{booking_id}|{code}",
        "expires_in_seconds": expires_in,
        "rotated_every": 180,
    }

@api.post("/bookings/{booking_id}/extend")
async def extend_booking(booking_id: str, body: ExtensionRequest, current=Depends(get_current_user)):
    b = await db.bookings.find_one({"id": booking_id, "user_id": current["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found")
    if b["status"] in ("completed", "cancelled"):
        raise HTTPException(status_code=400, detail="Booking already ended")

    extra_cost = body.extra_minutes * PRICE_PER_MIN
    user = await db.users.find_one({"id": current["id"]}, {"_id": 0})
    available = user.get("wallet_balance", 0) - user.get("wallet_locked", 0)
    if available < extra_cost:
        raise HTTPException(status_code=400, detail=f"Insufficient balance for extension. Need ₹{extra_cost}, available ₹{available}. Please top up.")

    new_expires = datetime.fromisoformat(b["expires_at"]) + timedelta(minutes=body.extra_minutes)
    extension = {"id": new_id(), "minutes": body.extra_minutes, "cost": extra_cost, "at": iso(now_utc())}
    await db.bookings.update_one(
        {"id": booking_id},
        {
            "$set": {"expires_at": iso(new_expires), "duration_minutes": b["duration_minutes"] + body.extra_minutes,
                     "locked_amount": b["locked_amount"] + extra_cost},
            "$push": {"extensions": extension},
        }
    )
    await db.users.update_one({"id": current["id"]}, {"$inc": {"wallet_locked": extra_cost}})

    await db.transactions.insert_one({
        "id": new_id(),
        "user_id": current["id"],
        "type": "extension_lock",
        "amount": -extra_cost,
        "booking_id": booking_id,
        "status": "locked",
        "description": f"Extended booking by {body.extra_minutes} min",
        "created_at": iso(now_utc()),
    })

    await _add_timeline(booking_id, "extended", f"Booking extended by {body.extra_minutes} minutes.", photo_url=None)
    await _push_notification(current["id"], "Booking Extended", f"+{body.extra_minutes} minutes added. ₹{extra_cost} locked.", "booking", booking_id=booking_id)

    updated = await db.bookings.find_one({"id": booking_id}, {"_id": 0})
    return updated

async def _settle_booking(booking_id: str, user_id: str, completed: bool = True) -> dict:
    b = await db.bookings.find_one({"id": booking_id}, {"_id": 0})
    if not b or b["status"] == "completed" or b["status"] == "cancelled":
        return b

    # Calculate actual minutes (capped at total duration)
    started = datetime.fromisoformat(b["started_at"])
    elapsed_min = min(b["duration_minutes"], max(1, int((now_utc() - started).total_seconds() // 60)))
    actual_cost = elapsed_min * PRICE_PER_MIN
    locked = b["locked_amount"]
    refund = max(0, locked - actual_cost)

    # Unlock & deduct
    await db.users.update_one(
        {"id": user_id},
        {"$inc": {"wallet_locked": -locked, "wallet_balance": -actual_cost}}
    )

    await db.transactions.insert_one({
        "id": new_id(),
        "user_id": user_id,
        "type": "booking_charge",
        "amount": -actual_cost,
        "booking_id": booking_id,
        "status": "success",
        "description": f"Paid {b['stander_name']} for {elapsed_min} min",
        "created_at": iso(now_utc()),
    })
    if refund > 0:
        await db.transactions.insert_one({
            "id": new_id(),
            "user_id": user_id,
            "type": "refund",
            "amount": 0,  # net zero - just unlock
            "booking_id": booking_id,
            "status": "success",
            "description": f"Unused buffer ₹{refund} unlocked back to available balance",
            "created_at": iso(now_utc()),
        })

    await db.bookings.update_one(
        {"id": booking_id},
        {"$set": {
            "status": "completed" if completed else "cancelled",
            "ended_at": iso(now_utc()),
            "actual_minutes": elapsed_min,
            "total_paid": actual_cost,
            "refunded_amount": refund,
        }}
    )
    return await db.bookings.find_one({"id": booking_id}, {"_id": 0})

@api.post("/bookings/{booking_id}/end")
async def end_booking(booking_id: str, current=Depends(get_current_user)):
    b = await db.bookings.find_one({"id": booking_id, "user_id": current["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found")
    result = await _settle_booking(booking_id, current["id"], completed=True)
    await _add_timeline(booking_id, "completed", "Booking ended by user.", photo_url=None)
    await _push_notification(current["id"], "Booking Completed", f"Your booking at {b['destination_name']} has ended.", "booking", booking_id=booking_id)
    return result

@api.post("/bookings/{booking_id}/handoff")
async def handoff(booking_id: str, body: HandoffRequest, current=Depends(get_current_user)):
    b = await db.bookings.find_one({"id": booking_id, "user_id": current["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found")
    expected = rotating_qr_token(booking_id)
    # QR payload format: QH|<id>|<code>
    code = body.qr_code.split("|")[-1] if "|" in body.qr_code else body.qr_code
    if code != expected:
        raise HTTPException(status_code=400, detail="Invalid or expired QR code")
    await _add_timeline(booking_id, "handoff_verified", "QR verified. Handoff completed.", photo_url=None)
    result = await _settle_booking(booking_id, current["id"], completed=True)
    return {"success": True, "booking": result}

# =============================
# Mock Stander simulation
# =============================
@api.post("/bookings/{booking_id}/simulate-next")
async def simulate_next_step(booking_id: str, current=Depends(get_current_user)):
    """Advance a booking to its next state with photo proof (used for demo)."""
    b = await db.bookings.find_one({"id": booking_id, "user_id": current["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found")
    flow = ["dispatched", "arrived", "in_line", "nearing_front", "handoff_ready"]
    if b["status"] not in flow:
        return b
    idx = flow.index(b["status"])
    if idx >= len(flow) - 1:
        return b
    next_status = flow[idx + 1]

    messages = {
        "arrived": ("Arrived at venue", f"{b['stander_name']} has arrived at {b['destination_name']}."),
        "in_line": ("Joined the line", f"In line with approximately {random.randint(15,30)} people ahead."),
        "nearing_front": ("Nearing the front!", "Only a few people left — start heading over!"),
        "handoff_ready": ("Ready for handoff", "Your Stander is at the front. Show your QR now."),
    }
    title, body_txt = messages[next_status]
    photo = random.choice(PROOF_IMAGES.get(next_status, [])) if next_status in PROOF_IMAGES else None

    people_ahead = None
    if next_status == "in_line":
        people_ahead = random.randint(15, 25)
    elif next_status == "nearing_front":
        people_ahead = random.randint(1, 5)
    elif next_status == "handoff_ready":
        people_ahead = 0

    update = {"status": next_status}
    if people_ahead is not None:
        update["current_people_ahead"] = people_ahead
    await db.bookings.update_one({"id": booking_id}, {"$set": update})

    await _add_timeline(booking_id, next_status, body_txt, photo_url=photo, people_ahead=people_ahead)
    await _push_notification(current["id"], title, body_txt, "booking", booking_id=booking_id, photo_url=photo)

    # Check prompt thresholds
    if people_ahead is not None and people_ahead > 0:
        for threshold in b.get("prompt_thresholds", []):
            if people_ahead <= threshold:
                await _push_notification(
                    current["id"],
                    f"~{threshold} people remaining",
                    f"You requested an alert — only {people_ahead} people ahead.",
                    "prompt",
                    booking_id=booking_id
                )
                break

    return await db.bookings.find_one({"id": booking_id}, {"_id": 0})

# =============================
# Reviews
# =============================
@api.post("/bookings/{booking_id}/review")
async def submit_review(booking_id: str, body: ReviewRequest, current=Depends(get_current_user)):
    b = await db.bookings.find_one({"id": booking_id, "user_id": current["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found")
    if b.get("reviewed"):
        raise HTTPException(status_code=400, detail="Already reviewed")
    if body.rating < 1 or body.rating > 5:
        raise HTTPException(status_code=400, detail="Rating must be 1-5")

    review_id = new_id()
    review = {
        "id": review_id,
        "booking_id": booking_id,
        "user_id": current["id"],
        "stander_id": b["stander_id"],
        "stander_name": b["stander_name"],
        "rating": body.rating,
        "review": body.review,
        "tip_amount": body.tip_amount,
        "created_at": iso(now_utc()),
    }
    await db.reviews.insert_one(review)

    # Tip deduction
    if body.tip_amount and body.tip_amount > 0:
        user = await db.users.find_one({"id": current["id"]}, {"_id": 0})
        avail = user.get("wallet_balance", 0) - user.get("wallet_locked", 0)
        if avail < body.tip_amount:
            raise HTTPException(status_code=400, detail="Insufficient balance for tip")
        await db.users.update_one({"id": current["id"]}, {"$inc": {"wallet_balance": -body.tip_amount}})
        await db.transactions.insert_one({
            "id": new_id(),
            "user_id": current["id"],
            "type": "tip",
            "amount": -body.tip_amount,
            "booking_id": booking_id,
            "status": "success",
            "description": f"Tip to {b['stander_name']}",
            "created_at": iso(now_utc()),
        })

    await db.bookings.update_one({"id": booking_id}, {"$set": {"reviewed": True, "rating": body.rating}})
    review.pop("_id", None)
    return review

# =============================
# Chat
# =============================
@api.get("/bookings/{booking_id}/messages")
async def get_messages(booking_id: str, current=Depends(get_current_user)):
    b = await db.bookings.find_one({"id": booking_id, "user_id": current["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found")
    msgs = await db.messages.find({"booking_id": booking_id}, {"_id": 0}).sort("created_at", 1).to_list(500)
    return msgs

@api.post("/bookings/{booking_id}/messages")
async def send_message(booking_id: str, body: ChatMessage, current=Depends(get_current_user)):
    b = await db.bookings.find_one({"id": booking_id, "user_id": current["id"]}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Booking not found")
    msg = {
        "id": new_id(),
        "booking_id": booking_id,
        "sender": "user",
        "text": body.text,
        "created_at": iso(now_utc()),
    }
    await db.messages.insert_one(msg)
    msg.pop("_id", None)

    # Auto-reply from Stander (mock)
    async def fake_reply():
        await asyncio.sleep(1.8)
        replies = [
            "Got it! I'll keep you posted.",
            "Sure thing, on it.",
            "Understood. Almost there.",
            "Thanks — all good on my side.",
            "Copy that. I'll text once I'm closer to the front.",
        ]
        reply = {
            "id": new_id(),
            "booking_id": booking_id,
            "sender": "stander",
            "text": random.choice(replies),
            "created_at": iso(now_utc()),
        }
        await db.messages.insert_one(reply)

    asyncio.create_task(fake_reply())
    return msg

# =============================
# Notifications
# =============================
async def _push_notification(user_id: str, title: str, body: str, kind: str,
                              booking_id: Optional[str] = None, photo_url: Optional[str] = None):
    notif = {
        "id": new_id(),
        "user_id": user_id,
        "title": title,
        "body": body,
        "kind": kind,
        "booking_id": booking_id,
        "photo_url": photo_url,
        "read": False,
        "created_at": iso(now_utc()),
    }
    await db.notifications.insert_one(notif)

async def _add_timeline(booking_id: str, step: str, description: str,
                         photo_url: Optional[str] = None, people_ahead: Optional[int] = None):
    entry = {
        "id": new_id(),
        "booking_id": booking_id,
        "step": step,
        "description": description,
        "photo_url": photo_url,
        "people_ahead": people_ahead,
        "created_at": iso(now_utc()),
    }
    await db.timeline.insert_one(entry)

@api.get("/notifications")
async def get_notifications(current=Depends(get_current_user)):
    items = await db.notifications.find({"user_id": current["id"]}, {"_id": 0}).sort("created_at", -1).limit(100).to_list(100)
    return items

@api.post("/notifications/mark-all-read")
async def mark_all_read(current=Depends(get_current_user)):
    await db.notifications.update_many({"user_id": current["id"], "read": False}, {"$set": {"read": True}})
    return {"success": True}

@api.get("/notifications/unread-count")
async def unread_count(current=Depends(get_current_user)):
    c = await db.notifications.count_documents({"user_id": current["id"], "read": False})
    return {"count": c}

# =============================
# Disputes & Support
# =============================
@api.post("/disputes")
async def create_dispute(body: DisputeRequest, current=Depends(get_current_user)):
    dispute = {
        "id": new_id(),
        "user_id": current["id"],
        "booking_id": body.booking_id,
        "subject": body.subject,
        "description": body.description,
        "status": "open",  # open -> in_review -> resolved
        "created_at": iso(now_utc()),
        "updates": [],
    }
    await db.disputes.insert_one(dispute)
    dispute.pop("_id", None)
    await _push_notification(current["id"], "Dispute Filed", "Your dispute has been filed. Our team will respond soon.", "dispute")
    return dispute

@api.get("/disputes")
async def list_disputes(current=Depends(get_current_user)):
    items = await db.disputes.find({"user_id": current["id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return items

@api.get("/disputes/{dispute_id}")
async def get_dispute(dispute_id: str, current=Depends(get_current_user)):
    d = await db.disputes.find_one({"id": dispute_id, "user_id": current["id"]}, {"_id": 0})
    if not d:
        raise HTTPException(status_code=404, detail="Dispute not found")
    return d

# =============================
# Mount
# =============================
app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
