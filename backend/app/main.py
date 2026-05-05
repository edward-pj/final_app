"""Unified NEAV backend. One FastAPI process, three routers (auth + driver + user)."""
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from starlette.middleware.cors import CORSMiddleware
import logging

from .db import db, ensure_indexes, close
from .helpers import iso, now_utc
from .routers import auth as auth_router
from .routers import driver as driver_router
from .routers import user as user_router
from .routers import ws as ws_router
from .services import realtime

logging.basicConfig(level=logging.INFO,
                    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await ensure_indexes()
    logging.getLogger("neav").info("Indexes ready, app booting")
    yield
    await close()


app = FastAPI(title="NEAV Unified API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router.router)
app.include_router(driver_router.router)
app.include_router(user_router.router)
app.include_router(ws_router.router)


@app.get("/api/realtime/stats")
async def realtime_stats():
    return realtime.stats()


@app.get("/api/health")
async def health():
    try:
        await db.command("ping")
        return {"ok": True, "time": iso(now_utc())}
    except Exception as e:
        return JSONResponse({"ok": False, "err": str(e)}, status_code=500)


@app.get("/api/")
async def root():
    return {"service": "NEAV Unified API", "status": "ok", "time": iso(now_utc())}
