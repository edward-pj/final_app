# QueueHero — User App PRD

## Product
On-demand queue-standing marketplace. USERS book verified "Standers" to wait in line at restaurants, government offices, events, and product launches. Standers track their position in real-time with photo proofs; users complete handoff via a rotating secure QR code.

## Tech Stack (adapted to Emergent platform)
- **Frontend**: Expo SDK 54 (React Native + React 19) with Expo Router (file-based navigation)
- **Backend**: FastAPI on port 8001 (all routes `/api/*`)
- **Database**: MongoDB (motor async driver)
- **Auth**: Custom phone OTP (mocked — fixed code `123456`) + JWT bearer tokens (30-day expiry)
- **QR**: `react-native-qrcode-svg` with rotating SHA-256 tokens (3-min windows)
- **Icons**: `lucide-react-native`
- **Theme**: Tactical dark mode (per design_guidelines.json archetype "Performance Pro")

## Core Features (MVP scope — fully implemented)

### Authentication
- Phone + country code entry, terms consent
- 6-digit OTP verification screen with auto-advance between boxes
- 30-second resend cooldown
- JWT token stored in AsyncStorage

### Wallet
- Balance display with locked vs available breakdown
- ₹500 minimum balance enforcement (booking blocked otherwise)
- Non-withdrawable disclosure on every relevant screen
- Mock top-up flow: ₹100–₹50,000, methods Card/UPI/Net Banking
- Full transaction history with typed entries (topup, booking_lock, booking_charge, tip, refund)

### Discovery
- Stylised pseudo-map with animated grid, roads, and interactive Stander pins
- 6 seeded Standers with avatars, ratings, badges, ETA, price/min
- 5 category chips (Restaurant, Government, Event, Product Launch, Other)
- Destination search across 8 seeded venues in Mumbai

### Booking Creation
- Destination picker with search
- Duration picker: 30m / 1h / 2h presets + custom (15-480 min)
- ₹5/min transparent fare breakdown with 20% extension buffer
- Instructions textarea
- Prompt thresholds (20/10/5/1 people) — user selectable
- Wallet balance check before confirmation

### Live Tracking
- Map with Stander + User pins
- 5-step progress bar (dispatched → arrived → in_line → nearing_front → handoff_ready)
- Live stats: time remaining, people ahead, total duration
- Timeline with photo proof gallery (tap to expand)
- Stander simulation button ("Advance Stander") to mock real-time updates
- Extension modal with +15/30/60 min options (wallet re-validated)
- Anonymised in-app chat (auto-reply from Stander after 1.8s) + mocked VoIP call
- End booking button with confirmation

### Handoff
- Rotating QR code (3-min windows) with live countdown timer
- SVG QR rendering with white container for scanner compatibility
- "Simulate Stander scan" button to complete the handoff

### Review & Tip
- 5-star rating
- Optional text review
- Tip chips (₹20/50/100/200) + custom amount
- Wallet-validated tip deduction

### Notifications Center
- Real-time feed of booking events, wallet events, prompts, disputes
- Photo thumbnails for proof notifications
- Unread badge on Home
- Mark-all-read action

### Disputes & Support
- In-app ticket creation (subject + description)
- Status tracking (open / in_review / resolved)
- Auto-linked to booking context

## Differentiators
- Transparent ₹5/minute pricing displayed upfront
- Wallet with non-withdrawable funds and ₹500 minimum guarantees Stander payment
- Rotating QR handoff prevents screenshot fraud
- Timeline photo proofs build trust and support dispute resolution
- User-settable people-remaining prompts (unique feature)

## Integrations (all mocked per user choice)
- **OTP**: mocked — any phone + fixed `123456` code
- **Payments**: mocked wallet top-up (no real Stripe charge)
- **Maps**: custom pseudo-map component (works in Expo Go web preview without native modules)
- **Push notifications**: in-app notification center only
- **Stander actions**: simulated via `/simulate-next` endpoint to advance booking state

## Deferred (future iterations)
- Real Twilio OTP
- Real Stripe Connect payouts to Standers
- Native maps (react-native-maps) for device builds
- FCM/APNS push notifications
- Admin dashboard for dispute resolution (backend data model ready)
- Stander companion app
- Websocket live-location streaming
- Root/jailbreak detection, device binding
