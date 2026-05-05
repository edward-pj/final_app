"""WebSocket gateway. Auth is via JWT in the `?token=` query string.

Why query string and not Authorization header? Browsers + RN clients can't set
arbitrary headers on WebSocket handshakes — putting the token in the URL is
the standard workaround. JWT is short-lived and bound to the principal so
querystring leakage in proxy logs is the only concern; for prod, terminate WS
at a reverse proxy that strips access logs.
"""
import logging
import jwt
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query

from ..settings import JWT_SECRET, JWT_ALGO
from ..db import db
from ..services import realtime

router = APIRouter()
log = logging.getLogger("ws")


@router.websocket("/ws")
async def ws_endpoint(websocket: WebSocket, token: str = Query(...)):
    # 1. Validate JWT before accepting (closes with 4401 on bad auth)
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
        principal_id = payload["sub"]
        roles = payload.get("roles", [])
    except jwt.ExpiredSignatureError:
        await websocket.close(code=4401)
        return
    except jwt.InvalidTokenError:
        await websocket.close(code=4401)
        return

    # 2. Confirm principal still exists
    p = await db.principals.find_one({"id": principal_id}, {"_id": 0, "id": 1})
    if not p:
        await websocket.close(code=4401)
        return

    # 3. Accept + register
    await websocket.accept()
    realtime.register(principal_id, roles, websocket)

    try:
        await websocket.send_json({"type": "connected", "data": {"principal_id": principal_id, "roles": roles}})
        # Keep socket open; we don't expect inbound messages from clients (one-way push).
        # If the client sends anything we just discard it — but we still need to read so the
        # connection is correctly closed when the peer goes away.
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except Exception as e:
        log.warning(f"WS error principal={principal_id}: {e}")
    finally:
        realtime.unregister(principal_id, websocket)
