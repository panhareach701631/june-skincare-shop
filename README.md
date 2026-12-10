# June Skincare Shop — E-Commerce & Two-Way Telegram Customer Order System

A complete, production-ready skincare e-commerce platform built with **React + Vite + Tailwind CSS + Framer Motion**, **Node.js + Express**, **PostgreSQL (Supabase)**, **Supabase Storage**, and the official **Telegram Bot API (`@JuneSkinCareShopBot`)**.

Guests can browse, filter, and check out with **zero registration or login**, optionally connect their Telegram chat via a secure single-use deep link, and receive rich product-photo order cards, KHQR verification alerts, and live delivery status updates edited cleanly in-place as administrators manage orders from either the **Telegram Admin Group** or the **Web Admin Dashboard**.

---

## Key Features

### 1. Customer Website (Guest Shopping — No Account Required)
- **9 Complete Pages**: Homepage, Shop, Product Details, Shopping Cart, Guest Checkout, Order Confirmation, Order Tracking, About Us, Contact Us.
- **Editorial White & Sage Green Design**: Responsive mobile-first layout, studio product photography, loading skeletons, slide-over animated cart drawer, Framer Motion transitions, and toast notifications.
- **Shop & Discovery**: Search, filter by category, brand, price range, in-stock, new arrivals, best sellers, and sort options.
- **Guest Checkout**: Full name, phone, province, district, commune, village, street/house number, optional delivery instructions, automatic delivery zone fee & free-delivery threshold calculation, **COD** and **KHQR** payment options.
- **Backend Authoritative Validation**: The server independently recalculates product prices, discounts, stock availability (with PostgreSQL `SELECT ... FOR UPDATE` row locking to prevent overselling), delivery zone fees, and totals.

### 2. Two-Way Telegram Bot (`@JuneSkinCareShopBot`)
- **Secure Deep-Link Connection**: Clicking **Connect Telegram** generates a cryptographically random, short-lived, single-use token (never exposing customer PII in the deep link). Pressing **Start** validates the token, prevents token reuse/hijacking, and links the customer's `telegram_chat_id` to their checkout session or order.
- **Rich Customer Order Card**: Sends actual product photos via `sendPhoto` (1 image) or `sendMediaGroup` (multiple products) along with itemized details, subtotal, delivery fee, total, payment status, address summary, and a **Track My Order** inline button.
- **In-Place Status Edits**: Stores Telegram `message_id` in `telegram_message_logs` and edits the customer's existing order card cleanly on every status or payment update (falling back to a new update only if editing is not possible).
- **Private Admin Group Controls**: Sends formatted `NEW ORDER RECEIVED` alerts with inline buttons (`Confirm Order`, `Reject Order`, `Processing`, `Shipped`, `Delivered`) and KHQR payment approval buttons. Strictly validates administrator Telegram user IDs, webhook secret header, order status transitions, and callback idempotency.

### 3. Secure Order Tracking & Payment Verification
- **Private Tracking**: Look up by unguessable tracking link (`?token=...`) or exact `Order Number + Phone Number` with masked personal details and a 5-step progress timeline.
- **Manual KHQR Verification**: Uploaded screenshots are stored in a **private** bucket/directory and **never** auto-verified. Admins manually review receipts against their bank account before approving or rejecting, triggering an immediate Telegram update to the customer.

### 4. Separate Admin Dashboard (`/admin`)
- **Dashboard KPIs**: Total sales, monthly revenue, total/pending/completed orders, active products, low stock alerts, recent orders, best-selling products.
- **Full Management Modules**: Orders (with Telegram logs & retry button), Payments (proof viewer + verify/reject/mark paid), Products & Inventory (multi-image upload + archive), Delivery Zones (fees & free thresholds), Sales Reports & CSV Export, Shop Settings (branding, logo, KHQR upload), and Immutable Audit Logs.

### 5. Customer Accounts, Sessions & Official Telegram Mini App (Upgraded)
- **Optional Customer Accounts (`/login`, `/register`, `/account`)**: Email/phone registration & sign-in, DB-backed revocable sessions (`user_sessions`), `login_history`, saved shipping address, and a visual 5-step order process tracker — while keeping 100% guest checkout intact.
- **Official Telegram Mini App**: Loads Telegram's WebApp SDK, cryptographically verifies `initData` via HMAC-SHA256 on the backend (`POST /api/auth/telegram-miniapp`), prevents duplicate customer accounts, auto-links Telegram notifications at checkout, and adds bot commands (`/start`, `/shop`, `/orders`, `/help`) + `npm --prefix backend run set-miniapp`.
- **Admin Controls**: Manage customer `account_status` (`active`, `suspended`, `disabled`) in `/admin/customers`, configure Excel `.xlsx` reports & period-scoped Clear History in `/admin/reports`, and toggle automated Telegram notifications in `/admin/settings`.
- **Beginner Upgrade & Free Hosting Guide**: See [`UPGRADE_AND_DEPLOYMENT_GUIDE.md`](./UPGRADE_AND_DEPLOYMENT_GUIDE.md) for full step-by-step instructions.

---

## Project Structure

```text
june-skincare-shop/
├── backend/
│   ├── src/
│   │   ├── config/          # env.js, db.js (PostgreSQL pg Pool + local PGlite), storage
│   │   ├── db/              # migrate.js, seed.js, createAdmin.js, setWebhook.js
│   │   ├── middleware/      # JWT admin auth, rate limiters, multer upload validation
│   │   ├── routes/          # Public API, Telegram webhook, and /admin/* routes
│   │   ├── services/        # orderService, paymentService, telegramClient, telegramService, storageService
│   │   ├── utils/           # statusMachine, validators, formatters
│   │   ├── app.js           # Express app factory
│   │   └── server.js        # Server bootstrap + background retry timer
│   ├── tests/               # Automated E2E + mock Telegram HTTP API test suite
│   ├── uploads/seed/        # Bundled studio product images & demo KHQR card
│   └── .env.example
├── database/
│   ├── migrations/001_initial_schema.sql   # All 20 relational PostgreSQL tables
│   └── supabase_storage.sql                # Public + private Supabase Storage buckets & policies
├── frontend/
│   ├── public/images/       # Studio product photography & hero banner
│   ├── src/                 # React pages, components, contexts, Tailwind styling
│   ├── vercel.json          # Vercel SPA routing config
│   └── .env.example
├── render.yaml              # Free-tier Render deployment blueprint
└── package.json
```

---

## Windows Setup Instructions (PowerShell)

### Prerequisites
- **Node.js 20+** (tested on Node v24) & **npm**
- Optional for local dev: PostgreSQL / Supabase account (if `DATABASE_URL` is left empty in `backend/.env`, the backend automatically runs **embedded real PostgreSQL via PGlite** stored in `backend/data/pglite` so you can run the full stack immediately on Windows!)

### 1. Install Dependencies
```powershell
cd "d:\Year  4\Proje\june-skincare-shop"
npm run install:all
```

### 2. Configure Environment Files
```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

Edit `backend/.env` and fill in your credentials when ready:
- `DATABASE_URL` — Your Supabase PostgreSQL connection string (leave empty for local embedded PostgreSQL).
- `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` — For cloud image & private payment proof storage (optional locally; falls back to `backend/uploads/`).
- `TELEGRAM_BOT_TOKEN` — Token from `@BotFather` for `@JuneSkinCareShopBot`.
- `TELEGRAM_ADMIN_GROUP_ID` — Numeric negative chat ID of your private admin Telegram group (e.g., `-1001234567890`).
- `TELEGRAM_ADMIN_USER_IDS` — Comma-separated numeric Telegram user IDs authorized to click admin order buttons.
- `TELEGRAM_WEBHOOK_SECRET` — A strong random string verified via `X-Telegram-Bot-Api-Secret-Token`.
- `JWT_SECRET` — Strong 64-character random string for Admin Dashboard sessions.

### 3. Run Migrations & Seed Data
```powershell
npm run migrate
npm run seed
```
Default seeded admin login:
- **URL**: `http://localhost:5173/admin/login`
- **Email**: `admin@juneskincare.shop`
- **Password**: `JuneAdmin2026!` *(change immediately in production via `npm --prefix backend run create-admin`)*

### 4. Start Backend & Frontend Locally
Open two PowerShell terminals:

Terminal 1 (Backend API on `http://localhost:5000`):
```powershell
npm run dev:backend
```

Terminal 2 (Frontend Vite dev server on `http://localhost:5173`):
```powershell
npm run dev:frontend
```

---

## Automated End-to-End Testing

Run the full automated suite (tests real PostgreSQL transactions, guest checkout, stock deduction, admin group notifications, customer deep-link token validation, single-use enforcement, real multipart product photo uploads via `sendPhoto` & `sendMediaGroup`, in-place card editing, all 5 order lifecycle stages, KHQR proof upload & manual rejection, unauthorized admin callback blocking, duplicate callback idempotency, Telegram outage graceful degradation + retry recovery, unauthorized tracking blocking, and CSV exports):

```powershell
npm test
```

---

## Telegram Bot Configuration (`@JuneSkinCareShopBot`)

1. Open **@BotFather** in Telegram and obtain the bot token for `@JuneSkinCareShopBot`.
2. Create a **private Telegram group** for store administrators, add `@JuneSkinCareShopBot` to the group, and grant it permission to post/edit messages.
3. Find your group's chat ID (negative integer starting with `-100...`) and each authorized administrator's numeric Telegram User ID (e.g., using `@userinfobot`).
4. Add `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_GROUP_ID`, `TELEGRAM_ADMIN_USER_IDS`, and `TELEGRAM_WEBHOOK_SECRET` to your backend environment variables (NEVER in `frontend/.env`).
5. Once your backend is deployed over HTTPS, register the webhook:
   ```powershell
   npm --prefix backend run set-webhook -- https://your-backend.onrender.com/api/telegram/webhook
   ```

---

## Free-Tier Deployment Guide

### 1. Database & Storage — **Supabase (Free Tier)**
1. Create a new Supabase project.
2. Open **SQL Editor** and run [`database/migrations/001_initial_schema.sql`](database/migrations/001_initial_schema.sql).
3. Run [`database/supabase_storage.sql`](database/supabase_storage.sql) to create:
   - `june-public-assets` (public product images, logo, KHQR code)
   - `june-payment-proofs` (private bucket accessed ONLY by backend signed URLs)
4. Copy your **Session/Transaction Pooler** PostgreSQL connection string into `DATABASE_URL`, plus `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` into your backend host's environment variables.
5. Seed initial categories, brands, products, delivery zones, and admin user against Supabase:
   ```powershell
   npm --prefix backend run seed
   ```

### 2. Backend & Telegram Bot — **Render (Free Web Service)**
1. Push this repository to GitHub and create a new **Blueprint** or **Web Service** on Render pointing to `backend/` (see [`render.yaml`](render.yaml)).
2. Configure all required environment variables in Render (`DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `FRONTEND_URL`, `BACKEND_PUBLIC_URL`, `CORS_ORIGINS`, `JWT_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_GROUP_ID`, `TELEGRAM_ADMIN_USER_IDS`, `TELEGRAM_WEBHOOK_SECRET`).
3. Verify `GET https://your-backend.onrender.com/api/health` returns `status: "ok"`.
4. Register the HTTPS Telegram webhook using `npm --prefix backend run set-webhook`.

### 3. Frontend — **Vercel (Free Tier)**
1. Import the repository on Vercel and set **Root Directory** to `frontend`.
2. Add environment variables in Vercel:
   - `VITE_API_URL=https://your-backend.onrender.com/api`
   - `VITE_TELEGRAM_BOT_USERNAME=JuneSkinCareShopBot`
3. Deploy — [`frontend/vercel.json`](frontend/vercel.json) automatically handles client-side React Router paths (`/shop`, `/track`, `/admin`, etc.).

### Important Free-Tier Hosting Limitations & Mitigation
- **Cold Starts / Instance Sleep (Render Free Tier)**: Free Render web services spin down after ~15 minutes of inactivity and take 30–50 seconds to wake up on the next HTTP request.
  - **Impact on Telegram Webhooks**: Because this bot uses **HTTPS Webhooks** (not long polling), Telegram automatically queues and retries webhook deliveries if a cold start delays the first response, so customer `/start` links and admin button clicks are not permanently lost — though the first tap after idle sleep may take ~30 seconds.
  - **Impact on Background Retries**: The in-process `setInterval` retry loop in `server.js` only runs while the Node process is awake. To guarantee reliable retries of any failed Telegram notifications even on a sleeping free host:
    1. Admins can click **Retry Failed Telegram Queue** in **Admin Dashboard → Shop Settings** (or per-order in **Admin Orders**), OR
    2. Configure a free external cron service (e.g., cron-job.org / GitHub Actions) to periodically ping `/api/health` during store business hours.
- **Ephemeral Filesystem on Free Hosts**: Never rely on local disk uploads (`backend/uploads/`) in production on Render — always configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` so product images and private KHQR receipts persist permanently in Supabase Storage.
