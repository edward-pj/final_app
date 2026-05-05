# NEAV Project — Unified Backend (Status: shipped & green)

> Two sibling apps (`DRIVER_APP` "QStander" / worker side, `USER_APP` "Queue Hero" / customer side) were generated independently with siloed FastAPI backends. They are now merged into one process with a shared identity model, shared auth, and a cross-app booking ↔ task flow.

**Current state:** unified backend boots, Mongo connected, 12/12 integration tests passing, both Expo dev servers running.

---

## 1. System Overview

### Before merge

| Layer        | DRIVER_APP (QStander)                                  | USER_APP (Queue Hero)                                      |
| ------------ | ------------------------------------------------------ | ---------------------------------------------------------- |
| Backend      | FastAPI 0.110.1 + Motor                                | FastAPI 0.110.1 + Motor                                    |
| Entry        | `DRIVER_APP/backend/server.py` (876 lines)             | `USER_APP/backend/server.py` (880 lines)                   |
| Auth         | Opaque `session_token` in `workers` collection         | JWT (HS256, 30-day TTL), `JWT_SECRET` env                  |
| OTP          | Mock — `123456`                                        | Mock — `123456`                                            |
| Env Vars     | `MONGO_URL`, `DB_NAME`                                 | `MONGO_URL`, `DB_NAME`, `JWT_SECRET`                       |
| Frontend     | Expo SDK 54 + expo-router 6 + RN 0.81 (TS)             | Expo SDK 54 + expo-router 6 + RN 0.81 (TS)                 |
| Token        | AsyncStorage `qs_token`                                | AsyncStorage `qh_token`                                    |

### After merge

| Layer        | Unified service                                                                  |
| ------------ | -------------------------------------------------------------------------------- |
| Backend      | FastAPI 0.115+ + Motor 3.7+ (one process, three routers)                         |
| Entry        | `backend/app/main.py`                                                            |
| Auth         | Shared **JWT** (HS256), single `principals` collection, role guard               |
| Routers      | `/api/auth/*` · `/api/driver/*` · `/api/user/*` · `/api/health`                  |
| Frontends    | `apps/driver` and `apps/user` — both point at the same backend URL              |
| DB           | One Mongo, one DB (`neav`), one motor client                                     |

### Domain split (preserved)
- **Driver side** owns: workers, KYC, presence, offers, task lifecycle (accept → checkin → proof → handoff), penalties, earnings, payouts, surge heatmap, SOS.
- **User side** owns: users, wallet (balance + locked + available), categories, standers, destinations, bookings (estimate → create → extend → end → handoff), rotating QR, reviews/tips, chat, notifications, disputes.

### Cross-app integration
- `POST /api/user/bookings` **mirrors** the booking into the `tasks` collection with a `booking_id` link → it shows up in `/api/driver/offers`.
- Driver `POST /api/driver/offers/accept` flips the booking to `arrived` and stamps `stander_principal_id` on the user-side booking.
- Driver `POST /api/driver/tasks/proof` with `kind="end_of_queue"` flips the booking to `handoff_ready`.
- Driver `POST /api/driver/tasks/handoff` accepts **both** the rotating user-side token (`QH|<id>|<code>`) and the legacy static `qr_secret`.

---

## 2. Tech Debt & Conflicts (Research Findings)

| #  | Conflict                                                                                          | Resolution |
| -- | ------------------------------------------------------------------------------------------------- | ---------- |
| 1  | Two auth mechanisms: opaque session token vs JWT                                                  | ✅ Unified to JWT (`backend/app/security.py`) |
| 2  | OTP endpoint naming differs (`/auth/otp/verify` vs `/auth/verify-otp`)                            | ✅ Single shared `/api/auth/send-otp` + `/api/auth/verify-otp` |
| 3  | `workers` and `users` collections have incompatible shapes                                        | ✅ Collapsed into `principals` w/ `profile_user`, `profile_worker` sub-docs |
| 4  | Wallet models diverge (2-field vs 3-field)                                                        | ⚠️ Kept distinct (USD worker ledger / INR user wallet) — unified `ledger_entries` deferred |
| 5  | QR handoff incompatible (static vs rotating)                                                      | ✅ Driver verifier accepts both formats |
| 6  | Same `MONGO_URL` + `DB_NAME` envs but each expected separate DB                                   | ✅ Single `neav` DB; collections share namespace cleanly |
| 7  | Standers/categories/destinations hard-coded inside `USER_APP/backend/server.py` (lines 151–372)   | ✅ Moved to `backend/app/seed.py` |
| 8  | DRIVER tests hardcoded a preview URL                                                              | ✅ New tests (`tests/integration/`) use httpx ASGI transport — no network at all |
| 9  | `emergentintegrations==0.1.0` (not on PyPI) in both `requirements.txt`                            | ✅ Removed; `backend/requirements.txt` rewritten |
| 10 | Python 3.14 lacked wheels for pinned `pandas` / `numpy` / `pydantic-core`                         | ✅ Removed unused `pandas`/`numpy`; bumped pydantic ≥2.10.4 (has 3.14 wheels) |
| 11 | No `mongod` on host                                                                               | ✅ Installed via `brew install mongodb-community@7.0`; running as brew service |
| 12 | Both `package.json` named `frontend` → namespace collision                                        | ⚠️ Names unchanged (no monorepo manager in use); they live in different dirs so no clash |

---

## 3. Merge Progress Tracker

Legend: `[ ]` not started · `[~]` in progress · `[x]` done

### Phase 0 — Environment & analysis
- [x] Deep-scan both folders, enumerate routes & schemas
- [x] Author this `CLAUDE.md`
- [x] Architecture decided: **Modular Monolith + Shared Gateway** (Option A, user-approved)
- [x] Provision MongoDB — `mongodb-community@7.0` via brew, running as service
- [x] Pin working `requirements.txt` for Python 3.14 (`backend/requirements.txt`)

### Phase 1 — Foundations
- [x] Repo layout: `/backend`, `/apps/driver`, `/apps/user`, `/packages/shared-schemas`, `/tests/integration`
- [x] Single FastAPI app (`backend/app/main.py`) with `/api/auth/*`, `/api/driver/*`, `/api/user/*`, `/api/health`
- [x] Unified `principals` collection: `{id, phone, roles[], profile_user, profile_worker, created_at, accepted_terms_at}`
- [x] Shared JWT auth issuer (`backend/app/security.py`); driver opaque session tokens replaced

### Phase 2 — Data unification
- [x] `users` + `workers` collapsed into `principals` (with `profile_user` / `profile_worker` sub-docs)
- [x] Seed data moved to `backend/app/seed.py` (categories, standers, destinations, proof images)
- [~] Wallet kept as two distinct sub-models (USD-style worker ledger, INR-style user wallet) — unified `ledger_entries` collection deferred until cross-currency requirements are clear

### Phase 3 — Cross-app integration
- [x] User booking mirrors into `tasks` with `booking_id` linkage → visible in `/api/driver/offers`
- [x] Driver accept flips booking to `arrived`; end-of-queue proof flips to `handoff_ready`
- [x] Unified handoff: rotating QR issued user-side, scanned driver-side; verifier supports both rotating and legacy formats
- [x] Single notifications collection keyed by `principal_id`
- [x] Single disputes collection (writable from both sides)

### Phase 4 — Verification
- [x] Integration suite at `tests/integration/` (3 files, 12 tests — see §6)
- [x] Boot smoke: `uvicorn app.main:app` boots; `GET /api/health` → `{ok: true}` with live Mongo ping
- [x] Integration suite green: **12/12 passed** (`pytest tests/integration -v`)
- [x] Live diagnostic curl checks (auth, role-guard, cross-app booking flow) — see §7
- [~] Frontend smoke: Metro is running on `:8081` (user) and `:8082` (driver) — pending an interactive run in user's own terminal to drive the UI

---

## 4. Architecture (chosen)

**Modular Monolith with a Shared Gateway.** One FastAPI process mounts three routers (`auth`, `driver`, `user`) over a unified Mongo schema. Cross-app integration happens through shared collections (`principals`, `tasks`/`bookings` linked by `booking_id`, `notifications`, `disputes`), not service-to-service calls. Cheapest to ship, easiest to debug; one deploy unit.

Rejected alternatives:
- **Microservices** — 4× ops cost, premature for two-app codebase.
- **Shared Gateway, separate backends** — bakes in duplication forever (two wallets, two notifications, etc.).

---

## 5. Files Changed in this Merge

### New (`backend/`)
```
backend/
├── .env.example                     # MONGO_URL, DB_NAME, JWT_SECRET, MOCK_OTP, PORT
├── .env                             # local dev copy (gitignored — same shape)
├── requirements.txt                 # rewritten: fastapi, uvicorn, motor, pydantic≥2.10.4, pyjwt, httpx, pytest…
└── app/
    ├── __init__.py
    ├── main.py                      # FastAPI factory; mounts auth/driver/user; /api/health; CORS; lifespan→ensure_indexes
    ├── settings.py                  # env loader; PRICE_PER_MIN, WALLET_MIN_BALANCE, EXTENSION_BUFFER_RATIO, GEOFENCE_M
    ├── db.py                        # lazy motor client + _DBProxy + ensure_indexes() + close()
    ├── security.py                  # issue_token(), current_principal(), require_role("user"|"worker")
    ├── helpers.py                   # now_utc, iso, new_id, clean_doc, haversine_km, compute_surge
    ├── seed.py                      # CATEGORIES, SEED_STANDERS, PRESET_DESTINATIONS, PROOF_IMAGES (extracted from old USER_APP)
    ├── routers/
    │   ├── __init__.py
    │   ├── auth.py                  # /api/auth/{send-otp,verify-otp,me} — shared OTP, JWT issuance, dual-role principals
    │   ├── driver.py                # /api/driver/* — KYC, presence, offers (incl. user-booking mirrors), accept/reject,
    │   │                            # tasks/{checkin,proof,notify-user-approaching,handoff,no-show},
    │   │                            # earnings/{summary,log}, penalties, payouts/cashout, history, disputes, sos, heatmap
    │   └── user.py                  # /api/user/* — wallet/{,topup,transactions}, categories, standers/{nearby,id},
    │                                # destinations/search, bookings/{estimate,create,list,id,timeline,qr,extend,end,
    │                                # handoff,simulate-next,review,messages}, notifications, disputes
    └── services/
        ├── __init__.py
        └── notify.py                # push() (notifications), audit() (audit_log), add_timeline()
```

### New (`tests/integration/`)
```
tests/integration/
├── __init__.py
├── pytest.ini                       # asyncio_mode=auto + session-scoped fixture & test loops (motor pin-loop fix)
├── conftest.py                      # ASGITransport http client; fixtures: user_token, worker_token, funded_user, kyc_worker
├── test_auth_unified.py             # 6 tests — OTP, dual-role, role guard, health
├── test_e2e_booking_flow.py         # 3 tests — full booking → offer → accept → checkin → proof → handoff → settlement
└── test_db_sanity.py                # 3 tests — health pings Mongo, tenant isolation, unique-phone index
```

### Moved (no edits)
- `DRIVER_APP/frontend/` → `apps/driver/`
- `USER_APP/frontend/` → `apps/user/`

### Edited
- `apps/driver/src/api.ts`
  - URL routing: paths starting with `/auth/` or `/health` → `/api/...`; everything else → `/api/driver/...`
  - `auth.requestOtp` and `auth.verifyOtp` rewritten to call `/api/auth/send-otp` and `/api/auth/verify-otp` with `country_code: "+1"`, `role: "worker"`, `accepted_terms: true`
- `apps/user/src/api.ts`
  - URL routing: `/auth/*` and `/health` → `/api/...`; everything else → `/api/user/...`
  - All existing call sites kept verbatim (they already used the new endpoint names)
- `CLAUDE.md` — rewritten over multiple passes (this file)

### Untouched (kept for reference, no longer imported by anything)
- `DRIVER_APP/backend/` (server.py, requirements.txt, tests/) — original siloed worker backend
- `USER_APP/backend/`  (server.py, requirements.txt, tests/) — original siloed customer backend
- `DRIVER_APP/{memory,test_reports,design_guidelines.json,test_result.md,README.md}`
- `USER_APP/{memory,test_reports,design_guidelines.json,test_result.md,README.md}`

These can all be deleted once you're confident in the unified service.

---

## 6. Tests Written & Run

### `tests/integration/test_auth_unified.py`
| Test | What it asserts |
|------|-----------------|
| `test_send_otp_returns_dev_code` | `POST /api/auth/send-otp` returns `dev_code: "123456"` |
| `test_invalid_otp_rejected` | `POST /api/auth/verify-otp` with `otp:"000"` → 400 |
| `test_terms_required` | `accepted_terms:false` → 400 |
| `test_dual_role_principal_is_one_record` | Same phone signing in as `user` then `worker` yields one principal with both roles in `roles[]` |
| `test_role_guard_blocks_cross_app_access` | A user-only token gets 403 on `/api/driver/earnings/summary` |
| `test_health` | `GET /api/health` → `{ok: true}` |

### `tests/integration/test_e2e_booking_flow.py`
| Test | What it asserts |
|------|-----------------|
| `test_booking_flows_into_driver_offers_and_settles` | User books → offer appears in `/api/driver/offers` with matching `booking_id` → worker accepts (booking flips to `arrived`) → checkin → end-of-queue proof (booking flips to `handoff_ready`) → user fetches rotating QR → worker scans → settlement, `earning.net_amount > 0` |
| `test_invalid_qr_rejected` | Bad QR on `/api/user/bookings/{id}/handoff` → 400 |
| `test_extension_locks_more_funds` | `/api/user/bookings/{id}/extend` increases booking `locked_amount` by `extra_minutes × ₹5` |

### `tests/integration/test_db_sanity.py`
| Test | What it asserts |
|------|-----------------|
| `test_health_pings_mongo` | `/api/health` returns `ok: true` (Mongo ping passes) |
| `test_user_cannot_see_other_users_bookings` | User B fetching User A's booking → 404 |
| `test_principals_collection_has_unique_phone_index` | A `{phone: 1}` unique index exists |

### Result of last run
```
$ pytest tests/integration -v
================== 12 passed, 11 warnings in 1.11s ==================
```

The 11 warnings are pyjwt's `InsecureKeyLengthWarning` because the dev `JWT_SECRET` is 11 bytes. Set a 32-byte secret in `backend/.env` for prod-grade.

### Test infrastructure notes
- Tests use **httpx `ASGITransport`** — no real uvicorn, no network, no port conflicts.
- Each pytest session uses a fresh DB name `neav_test_<random>` and drops it on teardown (`conftest.py:34`).
- `pytest.ini` sets `asyncio_default_fixture_loop_scope = session` and `asyncio_default_test_loop_scope = session` to keep motor on a single event loop (otherwise: `RuntimeError: Future attached to a different loop`).
- `db.py` uses a lazy `_DBProxy` so the motor client binds to whichever loop is running — required for both pytest and uvicorn to use the same module.

---

## 7. Live Diagnostics Performed

When the user reported "no details found" + "OTP failing", I reproduced both against the running stack:

| Probe | Result | Interpretation |
|-------|--------|----------------|
| `GET /api/health` | `200 {"ok":true}` | Backend healthy, Mongo pinged |
| `GET /api/` | `200 {"service":"NEAV Unified API",...}` | Root of API namespace works |
| `GET /api` (no slash) | `404 {"detail":"Not Found"}` | Use `/api/` (with slash) or any defined route |
| `GET /` | `404 {"detail":"Not Found"}` | No root handler outside `/api`, by design |
| `GET /api/foo` | `404 {"detail":"Not Found"}` | FastAPI's default 404 — not an app bug |
| `POST /api/auth/send-otp` | `200 {dev_code:"123456"}` | OTP request works |
| `POST /api/auth/verify-otp` (role: user) | `200` + JWT | Verify works |
| `POST /api/auth/verify-otp` (role: worker) | `200` + JWT | Verify works for worker too |
| `diff backend/.env backend/.env.example` | (no output) | All env keys present |
| `curl http://172.17.22.55:8000/api/health` | `200` | Backend reachable on LAN — phones on same Wi-Fi can hit it |

**Conclusion:** the reported symptoms didn't reproduce. "no details found" is FastAPI's standard 404 when you hit an undefined path; the API lives entirely under `/api/...`.

---

## 8. How to Run

### Prerequisites (already done)
```bash
# Mongo (one-time)
brew tap mongodb/brew
brew install mongodb-community@7.0
brew services start mongodb-community@7.0

# Python venv (one-time)
cd /Users/prathamjain/Desktop/neav_project
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt

# Frontend deps (one-time, per app)
(cd apps/driver && npm install)
(cd apps/user   && npm install)

# .env (one-time)
cp backend/.env.example backend/.env
```

### Three terminals to run everything

| Terminal | Command | Result |
|----------|---------|--------|
| **1 — Backend** | `cd /Users/prathamjain/Desktop/neav_project && source .venv/bin/activate && uvicorn app.main:app --reload --app-dir backend --host 0.0.0.0 --port 8000` | API on `:8000`, hot reload on |
| **2 — User app**   | `cd apps/user && EXPO_PUBLIC_BACKEND_URL="http://172.17.22.55:8000" npx expo start --port 8081` | Metro on `:8081`, press `i`/`a`/scan QR |
| **3 — Driver app** | `cd apps/driver && EXPO_PUBLIC_BACKEND_URL="http://172.17.22.55:8000" npx expo start --port 8082` | Metro on `:8082`, press `i`/`a`/scan QR |

> Replace `172.17.22.55` with your Mac's current LAN IP: `ipconfig getifaddr en0` (or `en1`).
> If using **iOS Simulator on this Mac only**, `http://localhost:8000` works.
> **Android emulator** uses `http://10.0.2.2:8000`.

### Tests
```bash
source .venv/bin/activate
pytest tests/integration -v          # 12 tests
pytest tests/integration -v -s       # with stdout
pytest tests/integration/test_e2e_booking_flow.py -v   # just e2e
```

### Useful endpoints
```
GET  /api/health
GET  /api/
POST /api/auth/send-otp                 {phone, country_code}
POST /api/auth/verify-otp               {phone, country_code, otp, role: "user"|"worker", accepted_terms}
GET  /api/auth/me                       # Bearer JWT

# user side
GET  /api/user/wallet
POST /api/user/wallet/topup             {amount, method}
GET  /api/user/standers/nearby?lat&lng
POST /api/user/bookings                 # creates booking AND mirrors task for drivers
GET  /api/user/bookings/{id}
GET  /api/user/bookings/{id}/qr
POST /api/user/bookings/{id}/handoff    {qr_code}

# driver side
POST /api/driver/kyc/submit
POST /api/driver/presence               {online, lat, lon}
GET  /api/driver/offers?lat&lon         # includes user-booking mirrors
POST /api/driver/offers/accept          {task_id}
POST /api/driver/tasks/checkin          {task_id, lat, lon}
POST /api/driver/tasks/proof            {task_id, photo_base64, lat, lon, kind}
POST /api/driver/tasks/handoff          {task_id, qr_payload}
GET  /api/driver/earnings/summary
```

### Stop everything
```bash
lsof -ti:8000,8081,8082 | xargs kill
brew services stop mongodb-community@7.0   # only if you want Mongo down too
```

### Phase-out
The original `DRIVER_APP/` and `USER_APP/` folders are kept for reference but no longer imported anywhere. Once you're confident the unified service has parity, they can be deleted.
