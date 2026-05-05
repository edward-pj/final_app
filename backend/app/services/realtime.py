"""In-memory WebSocket connection registry, keyed by principal_id.

Single-process only. To run multiple uvicorn workers behind a load balancer,
swap this for Redis pub/sub (every worker subscribes; emit publishes) — the
public API of `register/unregister/send_to/broadcast_role` stays the same.
"""
import asyncio
import json
import logging
from collections import defaultdict
from typing import Any
from fastapi import WebSocket

log = logging.getLogger("realtime")

# principal_id -> set of live WebSockets (a user can have phone + tablet open simultaneously)
_conns: dict[str, set[WebSocket]] = defaultdict(set)
# parallel index by role for cheap broadcast (e.g. notify all users)
_role_index: dict[str, set[str]] = defaultdict(set)


def register(principal_id: str, roles: list[str], ws: WebSocket) -> None:
    _conns[principal_id].add(ws)
    for r in roles:
        _role_index[r].add(principal_id)
    log.info(f"WS registered principal={principal_id} roles={roles} (now {len(_conns[principal_id])} sockets for this principal)")


def unregister(principal_id: str, ws: WebSocket) -> None:
    if ws in _conns.get(principal_id, set()):
        _conns[principal_id].discard(ws)
    if not _conns.get(principal_id):
        _conns.pop(principal_id, None)
        for s in _role_index.values():
            s.discard(principal_id)
    log.info(f"WS unregistered principal={principal_id}")


async def _safe_send(ws: WebSocket, payload: str) -> bool:
    try:
        await ws.send_text(payload)
        return True
    except Exception:
        return False


async def send_to(principal_id: str, event: str, data: Any) -> int:
    """Push an event to every live connection for this principal. Returns number of sockets that received it."""
    payload = json.dumps({"type": event, "data": data})
    sockets = list(_conns.get(principal_id, ()))
    if not sockets:
        return 0
    results = await asyncio.gather(*(_safe_send(s, payload) for s in sockets))
    return sum(1 for r in results if r)


async def broadcast_role(role: str, event: str, data: Any) -> int:
    """Push to every principal that has this role connected."""
    payload = json.dumps({"type": event, "data": data})
    pids = list(_role_index.get(role, ()))
    sent = 0
    for pid in pids:
        for ws in list(_conns.get(pid, ())):
            if await _safe_send(ws, payload):
                sent += 1
    return sent


def stats() -> dict:
    return {
        "principals": len(_conns),
        "sockets": sum(len(s) for s in _conns.values()),
        "by_role": {r: len(pids) for r, pids in _role_index.items()},
    }
