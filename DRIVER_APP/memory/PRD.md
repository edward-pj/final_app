# QStander — Worker App PRD

## Vision
A production-grade two-sided marketplace where Workers (Standers) earn by physically standing in queues on behalf of Customers. This codebase delivers the **Worker** app (React Native Expo) + backend (FastAPI + MongoDB).

## v1.0 Scope (MVP shipped)
### Implemented
- **OTP auth** (mocked Twilio, code `123456`)
- **KYC onboarding** — legal name, ID doc, selfie w/ liveness, bank linking (all mocked end-to-end; Stripe Connect, Plaid, Checkr BG check simulated)
- **Live dashboard** — map + heatmap zones w/ surge colors, online/offline toggle, current earnings HUD, live offer feed
- **Task offers** — 15s countdown modal, accept/reject, sorted by surge × distance
- **Surge pricing engine** — deterministic per-grid-cell with mock weather/event triggers (1.0× / 1.5× / 2.0× / 3.0×)
- **Active task flow** — navigation to venue (native maps), 50m geofence check-in, randomized proof interval (5–10 min), elapsed + next-proof countdown
- **Proof photo capture** — live in-app camera (expo-camera), watermark overlay (GPS, timestamp, job ID), anti-duplicate hash check, mock AI-liveness rejection
- **Penalty engine** — 2.5% per-min deduction for late proofs, 3-strike AI-fail suspension with 1-week earnings reversal (full audit trail)
- **End-of-queue proof** — required before handoff
- **QR handoff** — expo-camera barcode scanner + manual fallback; dynamic QR secret validated against task
- **No-show flow** — worker submits no-show proof, keeps full payout
- **Earnings & wallet** — available / pending / today / 7d / 30d, daily chart (7d), forecast (7d & 30d), per-task log, cashout to bank
- **Penalty audit log** with dispute button
- **Notifications feed** — penalty, payout, KYC, SOS events
- **Support center** — SOS button (GPS-tagged), dispute submission, dispute list
- **Profile** — KYC status, bank last-4, proof-fail counter, session logout

### Mocked (flagged for production)
- Twilio SMS OTP → always accepts `123456`
- Stripe Connect / Plaid → auto-links `****4242`
- Checkr background check → auto-approves
- AI liveness / anti-AI-image → heuristic (length + hash + random 4% reject)
- Anti-GPS spoofing → not enforced (relies on device GPS only)
- Weather/Event surge triggers → deterministic hash-based, not live API

### Deferred
- Customer-side app
- Real-time Socket.io (polling every 10s instead)
- Admin override panel
- PostgreSQL/Redis (all data in MongoDB)

## Tech Stack
- **Frontend**: Expo 54 + Expo Router, React Native, TypeScript, expo-camera, expo-location, AsyncStorage
- **Backend**: FastAPI + Motor (MongoDB async)
- **Design**: Uber Driver–inspired dark theme (`#000` base, `#CCFF00` lime, `#FF3B30` surge red)

## Key API Endpoints
```
POST /api/auth/otp/request       { phone }
POST /api/auth/otp/verify        { phone, code } → { token, worker }
GET  /api/auth/me                
POST /api/kyc/submit             { full_name, id_doc_base64, selfie_base64, bank_last4 }
POST /api/presence               { online, lat, lon }
GET  /api/offers?lat=&lon=       → { offers: [...] }
GET  /api/heatmap?lat=&lon=      → { zones: [...] }
POST /api/offers/accept          { task_id }
POST /api/offers/reject          { task_id }
GET  /api/tasks/active           
GET  /api/tasks/{id}             
POST /api/tasks/checkin          { task_id, lat, lon }
POST /api/tasks/proof            { task_id, photo_base64, lat, lon, kind }
POST /api/tasks/notify-user-approaching { task_id }
POST /api/tasks/handoff          { task_id, qr_payload }
POST /api/tasks/no-show          { task_id, photo_base64, lat, lon }
GET  /api/earnings/summary       → { wallet_available, today, week, month, series_7d, forecast_* }
GET  /api/earnings/log           
GET  /api/penalties              
POST /api/payouts/cashout        
GET  /api/history                
GET  /api/notifications          
POST /api/notifications/read-all 
POST /api/disputes               { subject, description, related_id }
GET  /api/disputes               
POST /api/sos                    { lat, lon }
```

## Monetization Hook (v2)
Platform takes a 20% fee on every handoff-confirmed payout; Worker sees net. Surge multipliers bumped 2% to platform margin during high-demand windows.
