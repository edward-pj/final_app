import uuid
import math
import hashlib
import random
from datetime import datetime, timezone, timedelta


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


def new_id() -> str:
    return str(uuid.uuid4())


def clean_doc(d):
    if d is None:
        return None
    d.pop("_id", None)
    return d


def haversine_km(a_lat, a_lon, b_lat, b_lon) -> float:
    R = 6371.0
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp, dl = math.radians(b_lat - a_lat), math.radians(b_lon - a_lon)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def compute_surge(lat: float, lon: float, category: str) -> dict:
    cell = f"{round(lat, 2)}_{round(lon, 2)}"
    seed = int(hashlib.md5(cell.encode()).hexdigest()[:8], 16)
    rng = random.Random(seed + now_utc().hour)
    r = rng.random()
    if r > 0.92:
        return {"multiplier": 3.0, "reason": "Major event nearby"}
    if r > 0.80:
        return {"multiplier": 2.0, "reason": "High demand area"}
    if r > 0.60:
        return {"multiplier": 1.5, "reason": "Rain at destination"}
    return {"multiplier": 1.0, "reason": "Normal demand"}
