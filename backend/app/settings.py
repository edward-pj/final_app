import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "neav")
JWT_SECRET = os.environ.get("JWT_SECRET", "dev-secret-change-me")
JWT_ALGO = "HS256"
JWT_TTL_DAYS = 30
MOCK_OTP = os.environ.get("MOCK_OTP", "123456")

PRICE_PER_MIN = 5
WALLET_MIN_BALANCE = 500
EXTENSION_BUFFER_RATIO = 0.2
GEOFENCE_M = 50
