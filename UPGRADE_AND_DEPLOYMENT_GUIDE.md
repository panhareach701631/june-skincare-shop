# June Skincare Shop — Production Web App & Telegram Mini App Guide

This guide explains **everything that was upgraded**, how each part of your project works in plain, beginner-friendly language, how to run and test it on Windows, and how to deploy both your **Website** and **Telegram Mini App** for free.

---

## 1. What Was Upgraded (Summary of Changes)

Your existing June Skincare Shop (guest checkout, COD + KHQR payments, two-way Telegram Bot notifications, mobile storefront, mobile Admin Dashboard, Excel `.xlsx` reports & Clear History) was preserved 100% and upgraded with:

1. **Complete Customer Accounts & Session Management (Phase 4)**
   - Customers can still shop as guests **OR** register/sign in with email or phone + password (`/register`, `/login`, `/account`).
   - Database-backed sessions (`user_sessions`) support real expiration, immediate single-device logout, and **Sign Out All Devices**.
   - Every login attempt (success or failure) is recorded in `login_history`.
   - Role-based access control (`customer` vs `admin`) prevents customers from accessing `/api/admin/*`.
   - Admins can manage customer account statuses (`active`, `suspended`, `disabled`) in `/admin/customers`; suspending/disabling immediately revokes active sessions.

2. **Official Telegram Mini App + Bot Commands (Phase 5)**
   - Loaded the official Telegram WebApp SDK (`https://telegram.org/js/telegram-web-app.js`) so the entire storefront runs smoothly inside Telegram on mobile.
   - Added **backend cryptographic HMAC-SHA256 verification** (`verifyTelegramInitData`) of Telegram's `initData`. The backend never trusts unverified frontend Telegram data and **never creates duplicate customer accounts**.
   - Added bot commands `/start`, `/shop`, `/orders`, and `/help`, plus an inline **Open June Skincare Shop** Mini App launch button and a setup script (`npm --prefix backend run set-miniapp`).
   - Mini App customers have their name/address pre-filled and their Telegram chat **auto-linked** at checkout so they receive instant order cards without extra clicks.

3. **Process Tracking & Customer Portal (Phase 6)**
   - New `/account` page with 3 clean tabs: **My Orders** (5-step visual progress tracker: `Pending` → `Confirmed` → `Processing` → `Shipped` → `Completed`), **Profile & Saved Address**, and **Login History & Security**.

4. **Admin-Managed Telegram Notification Settings (Phase 7)**
   - In `/admin/settings`, admins can configure the **Telegram Mini App URL** and toggle automated alerts on/off:
     - New Order Alerts
     - KHQR Payment Proof Alerts
     - Customer Order Status Updates
     - New Customer Registration Alerts

5. **Expanded Automated Testing (Phase 8)**
   - Automated E2E test suite expanded from 8 to **10 full test suites** (`10/10` passing) covering registration, login, RBAC, logout revocation, admin suspension, Telegram Mini App HMAC-SHA256 verification (valid, deduplication, tampered, expired), auto-linked Mini App checkout, bot commands, and notification toggles.

---

## 2. Files Created & Modified

### Database
- **Created** `database/migrations/003_auth_sessions_and_miniapp.sql` — Adds optional auth & Telegram columns to `customers`, creates `user_sessions` and `login_history` tables, and seeds default notification & Mini App settings.

### Backend (`backend/`)
- **Created** `backend/src/utils/telegramInitData.js` — Official Telegram Mini App `initData` HMAC-SHA256 cryptographic verifier (`timingSafeEqual` + 24-hour freshness check).
- **Created** `backend/src/routes/auth.js` — Customer authentication & portal API (`/register`, `/login`, `/telegram-miniapp`, `/me`, `/profile`, `/my-orders`, `/login-history`, `/logout`, `/logout-all`).
- **Created** `backend/src/db/setMiniAppMenu.js` — Registers bot commands (`/start`, `/shop`, `/orders`, `/help`) and sets the Telegram Chat Menu Button to open your Mini App.
- **Modified** `backend/src/middleware/auth.js` — Added DB-backed `createUserSession`, `requireCustomerAuth`, `optionalCustomerAuth`, and session revocation checks for both admins and customers.
- **Modified** `backend/src/services/telegramService.js` — Added `handleBotCommand`, Mini App inline button builder, `notifyNewRegistration`, and admin notification toggle checks.
- **Modified** `backend/src/routes/telegramWebhook.js` & `backend/src/services/telegramPolling.js` — Routed all `/` bot commands through `handleBotCommand`.
- **Modified** `backend/src/routes/orders.js` & `backend/src/services/orderService.js` — Connected `optionalCustomerAuth` to checkout so logged-in/Mini App orders reuse the customer's account (zero duplicates) and auto-link Telegram updates.
- **Modified** `backend/src/routes/admin/auth.js` — Added DB session creation, `login_history` logging, and `POST /api/admin/auth/logout`.
- **Modified** `backend/src/routes/admin/customers.js` — Added email, Telegram username, `account_status`, `login_history`, and `PATCH /api/admin/customers/:id/status`.
- **Modified** `backend/src/routes/admin/settings.js` — Added `mini_app_url` and `notify_*` private toggle keys.
- **Modified** `backend/src/app.js`, `backend/package.json`, `backend/tests/e2e.test.js` — Mounted `/api/auth`, added `set-miniapp` script, and added E2E Tests 9 & 10.

### Frontend (`frontend/`)
- **Created** `frontend/src/services/telegramWebApp.js` — Safe wrapper for `window.Telegram.WebApp` (`ready`, `expand`, theme colors, native `BackButton`).
- **Created** `frontend/src/context/CustomerAuthContext.jsx` — Manages customer sessions and automatic backend-verified Telegram Mini App login.
- **Created** `frontend/src/pages/LoginPage.jsx`, `RegisterPage.jsx`, `AccountPage.jsx` — Mobile-first customer sign-in, registration, order process tracker, profile editor, and login history UI.
- **Modified** `frontend/index.html` — Included the official Telegram WebApp SDK script (no browser zoom hacks).
- **Modified** `frontend/src/api/client.js` — Automatically attaches `june_customer_token` for `/auth/*` & `/orders/*` and `june_admin_token` for `/admin/*`.
- **Modified** `frontend/src/App.jsx`, `Navbar.jsx`, `CheckoutPage.jsx`, `AdminAuthContext.jsx`, `AdminCustomersPage.jsx`, `AdminSettingsPage.jsx`.

---

## 3. How Each Part Works (Beginner Explanation)

### Frontend (React + Vite + Tailwind CSS)
- Lives in `frontend/src/`.
- **Contexts** (`CartContext`, `CustomerAuthContext`, `AdminAuthContext`, `SettingsContext`, `ToastContext`) share data across all pages cleanly.
- **Storefront** uses a warm Cream (`#F8F6F0`), Soft Blush (`#E8D5CE`), Dusty Rose (`#D17E8A`), and Soft Green (`#DCE8DC`) theme with responsive mobile-first layouts (2 cards per row on phones, 16px mobile inputs to prevent auto-zoom, zero horizontal scroll).
- **Admin Dashboard** (`/admin`) uses a separate clean White & Soft Green theme with a mobile bottom navigation bar (`Dashboard`, `Orders`, `Products`, `Customers`, `More`).

### Backend (Node.js + Express)
- Lives in `backend/src/`.
- Validates every price, stock count, discount, delivery fee, and status transition on the server — the frontend can never fake totals or oversell stock.
- Never exposes `TELEGRAM_BOT_TOKEN`, `JWT_SECRET`, or `SUPABASE_SERVICE_ROLE_KEY` to the browser.

### Database (PostgreSQL — Supabase in Production, Embedded PGlite Locally)
- Migrations live in `database/migrations/` (`001`, `002`, `003`) and run in order via `npm --prefix backend run migrate`.
- When `DATABASE_URL` in `backend/.env` is empty, the backend automatically uses real local PostgreSQL (`@electric-sql/pglite`) saved in `backend/data/pglite`.
- When you paste your Supabase `DATABASE_URL` into `backend/.env` (or Render), the exact same SQL queries run on Supabase PostgreSQL with zero code changes.

### Authentication & Sessions
- **Passwords** are hashed with `bcryptjs` (never stored in plain text).
- **Sessions** use signed JWTs paired with a `token_jti` row in `user_sessions`. Signing out or suspending an account marks `revoked_at = NOW()`, immediately invalidating the token even before it expires.
- **Guest Shopping** still works with zero sign-in required. If a guest later creates an account using the same phone number, the backend merges their record instead of creating a duplicate.

### Telegram Bot & Telegram Mini App
- **Bot Commands**:
  - `/start` — Sends welcome message + **Open June Skincare Shop** Mini App button (or processes a checkout deep-link token `/start <token>`).
  - `/shop` — Sends a quick button to launch the Mini App storefront.
  - `/orders` — Shows the customer's 5 most recent orders with live status and tracking links.
  - `/help` — Lists available commands and store contact info.
- **Telegram Mini App Sign-In Flow**:
  1. Customer opens the shop inside Telegram.
  2. Frontend reads the signed `window.Telegram.WebApp.initData` string and sends it to `POST /api/auth/telegram-miniapp`.
  3. Backend computes the official HMAC-SHA256 signature using `TELEGRAM_BOT_TOKEN` and checks that `auth_date` is recent.
  4. Backend finds the existing customer by `telegram_user_id` (or creates one once), issues a verified session token, and logs the sign-in.
  5. When the customer checks out inside the Mini App, their Telegram chat is automatically linked so order cards & delivery updates arrive right in Telegram.

---

## 4. How to Run Locally on Windows (PowerShell)

Open PowerShell in `d:\Year  4\Proje\june-skincare-shop`:

```powershell
# 1. Apply all database migrations (001, 002, 003)
npm --prefix backend run migrate

# 2. (First time only) Seed initial products, categories, delivery zones & admin
npm --prefix backend run seed

# 3. Start Backend API + local Telegram dev polling (Terminal 1)
npm run dev:backend

# 4. Start Frontend Vite server (Terminal 2)
npm run dev:frontend
```

- **Customer Storefront:** `http://localhost:5173`
- **Customer Account / Sign In:** `http://localhost:5173/login` and `/account`
- **Admin Dashboard:** `http://localhost:5173/admin/login` (`admin@juneskincare.shop` / `JuneAdmin2026!`)

---

## 5. How to Test the Project

### Automated End-to-End Tests (10 Suites)
```powershell
npm --prefix backend test
```
Expected result: `pass 10, fail 0`.

### Production Frontend Build Check
```powershell
npm --prefix frontend run build
```
Expected result: `✓ built` with exit code `0`.

### Manual Testing Checklist
1. **Guest Flow**: Add a product on `/shop` → complete `/checkout` → verify order confirmation & `/track`.
2. **Customer Auth Flow**: Register at `/register` → update saved address in `/account` → place an order → see it appear in `/account` with the 5-step progress tracker → test **Sign Out**.
3. **Admin Flow**: Sign in at `/admin/login` → inspect `/admin/customers` (view login history, test status buttons) → inspect `/admin/settings` (test Telegram notification toggles) → generate an Excel report in `/admin/reports`.
4. **Telegram Bot Flow (Local Dev)**: With `TELEGRAM_POLLING_DEV=true` in `backend/.env`, message `@JuneSkinCareShopBot` with `/start`, `/shop`, `/orders`, and `/help`.

---

## 6. Free Hosting & Deployment Guide (Vercel + Render + Supabase)

> **Security Rule:** NEVER commit `backend/.env` or `frontend/.env` to GitHub. Always set secrets only in the hosting provider's Environment Variables dashboard.

### Step 1 — Free Database & Storage (Supabase)
1. Create a free project at [supabase.com](https://supabase.com).
2. Copy the **Connection String (URI)** (Session Pooler recommended for Node.js) as `DATABASE_URL`.
3. Copy your **Project URL** (`SUPABASE_URL`) and **Service Role Key** (`SUPABASE_SERVICE_ROLE_KEY`).
4. In Supabase **SQL Editor**, run:
   - `database/migrations/001_initial_schema.sql`
   - `database/migrations/002_payment_reports_and_cycles.sql`
   - `database/migrations/003_auth_sessions_and_miniapp.sql`
   - `database/supabase_storage.sql`

### Step 2 — Free Backend & Telegram Bot Host (Render)
1. Push your project to GitHub (confirm `.gitignore` ignores `backend/.env`, `frontend/.env`, and `backend/data/`).
2. Create a **New Web Service** on [render.com](https://render.com) pointing to the `backend` root directory:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. Add Environment Variables in Render:
   - `NODE_ENV=production`
   - `DATABASE_URL=<your Supabase URI>`
   - `SUPABASE_URL=<your Supabase URL>`
   - `SUPABASE_SERVICE_ROLE_KEY=<your Supabase Service Role Key>`
   - `JWT_SECRET=<generate a random 64-char secret>`
   - `TELEGRAM_BOT_TOKEN=<your BotFather token>`
   - `TELEGRAM_BOT_USERNAME=JuneSkinCareShopBot`
   - `TELEGRAM_ADMIN_GROUP_ID=<your negative group ID>`
   - `TELEGRAM_ADMIN_USER_IDS=<your Telegram user ID>`
   - `TELEGRAM_WEBHOOK_SECRET=<generate a random 32-char secret>`
   - `TELEGRAM_POLLING_DEV=false`
   - `BACKEND_PUBLIC_URL=https://<your-render-service>.onrender.com`
   - `FRONTEND_URL=https://<your-vercel-app>.vercel.app`
   - `CORS_ORIGINS=https://<your-vercel-app>.vercel.app`
4. After Render deploys, run `npm run seed` (once) and change your admin password via `npm run create-admin`.

> **Free-Tier Sleep Note:** Render's free tier sleeps after 15 minutes of inactivity and wakes in ~30–50 seconds on the next request. Using the **HTTPS Telegram Webhook** (instead of polling) allows Telegram to wake your backend automatically and retry updates if the server is waking up.

### Step 3 — Free Frontend & Telegram Mini App Host (Vercel)
1. Import your GitHub repo on [vercel.com](https://vercel.com) with **Root Directory** set to `frontend`.
2. Add Environment Variable in Vercel:
   - `VITE_API_URL=https://<your-render-service>.onrender.com/api`
3. Deploy! Vercel automatically gives you a free HTTPS URL like `https://june-skincare-shop.vercel.app` (HTTPS is required by Telegram Mini Apps).
4. Copy that HTTPS URL into:
   - Render's `FRONTEND_URL` & `CORS_ORIGINS`
   - Your Admin Dashboard `/admin/settings` → **Telegram Mini App URL**

### Step 4 — Connect Telegram Webhook & Telegram Mini App Button
Once both Render and Vercel are live on HTTPS, run these two commands with your production env vars set (or via Render Shell):

```powershell
# Register the secure HTTPS Telegram Webhook
npm --prefix backend run set-webhook

# Register bot commands (/start, /shop, /orders, /help) & the Telegram Mini App Menu Button
npm --prefix backend run set-miniapp
```

You can also link a Mini App directly in `@BotFather`:
1. Message `@BotFather` → `/mybots` → select `@JuneSkinCareShopBot`.
2. Choose **Bot Settings** → **Menu Button** → **Configure menu button**.
3. Paste your Vercel HTTPS URL (`https://your-site.vercel.app`) and set the title to **Open Shop**.

---

## 7. Maintenance, Backups & Recovery

- **Database Backups (Supabase):**
  - Supabase automatically keeps daily backups on paid tiers; on the free tier, periodically export your database using `pg_dump "$DATABASE_URL" > backup_YYYYMMDD.sql` or download CSV/Excel reports from `/admin/reports`.
- **Local PGlite Backup:**
  - Copy the folder `backend/data/pglite` to a safe drive before major changes.
- **Updating the App Safely:**
  1. Test changes locally with `npm --prefix backend test` and `npm --prefix frontend run build`.
  2. Push to GitHub — Vercel and Render automatically redeploy.
  3. If you added a new SQL file in `database/migrations/`, run `npm --prefix backend run migrate` against production before testing.
- **Rotating Compromised Secrets:**
  - If a bot token is ever accidentally shared publicly, immediately message `@BotFather` → `/revoke` to generate a new token and update `TELEGRAM_BOT_TOKEN` in `backend/.env` and Render.
