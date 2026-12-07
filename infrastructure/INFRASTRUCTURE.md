# INFRASTRUCTURE - 1989SHACK-GAIH - v2.0

## Domains
- Backbone: 1989shack.com - Registrar: Aruba.it - DNS: Cloudflare - Ticket: 19313954A - Status: Pending Aruba.it -> Cloudflare Active
- API: api.1989shack.com - Points to Render API Service - Pending Cloudflare Active
- Cloudflare Nameservers: coco.ns.cloudflare.com, frank.ns.cloudflare.com

## Hosting - Render - Martin M Sheriff's Workspace
- WWI Hub: 1989SHACK-GAIH - Node.js Express - Frankfurt - Free - Live: one989shack-gaih.onrender.com - Branch: main - Auto-deploy: Enabled for now, Manual when live with real money
- CBL: one989shack-cbl.onrender.com - Live - Placeholder - Needs Rate Board content
- Marketplace: one989shack-marketplace.onrender.com - Live - Needs real products
- API: api.1989shack.com - To be created as separate Render service - Node.js Express
- Existing Services: DO NOT MODIFY - New services only

## Source Code - GitHub
- Repo: 1989shack / 1989SHACK-GAIH - Visibility: PRIVATE - MUST BE PRIVATE - Contains school / security apps
- Branch: main = Protected - No direct push without Martin approval - New work in deploy-clean branch
- GitLab: Mirror only - No deploy from GitLab
- Deploy Key: NOT used for Render - Render uses GitHub Integration OAuth - Private SSH key never leaves Martin's machine

## Database - Supabase
- Project: 1989SHACK - qghpxfmyoypqkkqrfwjl - EU West 1 - PostgreSQL 17 - ACTIVE_HEALTHY
- Rule: RLS ON before any customer data - No anonymous write - Auth0 sub as external ID, not Supabase UUID
- Tables: stores, products, orders, wwi_news, wwi_ads, wwi_stars, wwi_payments, cbl_rates, customers, audit_logs

## Identity - Auth0 ONLY
- Provider: 1989shack.auth0.com - Proposed Authority
- Firebase Auth: OFF - Must NOT run as competing identity
- Roles: Super Admin = Martin ONLY, Admin, Staff, Customer
- MFA: Required for privileged accounts

## Commerce - Shopify - Commerce Truth
- Store A: 1989shack.myshopify.com - Production Candidate
- Store B: q1xekv-hf.myshopify.com - My Store 4 - Coming Soon - Password Protected - DO NOT connect webhooks yet
- Store C: ruthlawju - TBD - Is it A renamed, B renamed, or new C? Martin to confirm
- Every product/order must carry store_id
- Shopify AI: Co-Pilot - Suggests, Martin approves - No price/order/refund change without Martin

## Payments - Stripe - Payment Truth
- One payment per order - Shopify OR Stripe, never both - Idempotency key required
- Every payment shows: USD amount, L$ amount, CBL Rate Used, Date, Payment ID

## CRM - Pipedrive - CRM Truth
- Domain: 1989shackinc.pipedrive.com
- Sync: New Customer -> Person, New Order -> Deal, Ad Request -> Deal, Star Application -> Deal
- No duplicate deals for same order - Idempotency

## Comms - Email / SMS
- Email: SendGrid OR Resend - ONE primary - Inspection pending - Domain verified only - No both in production for same domain without separation
- SMS: Twilio - Order status, alerts
- Storage: Amazon S3 - Private buckets, least-privilege IAM, signed URLs

## Play Store - FlutterFlow
- Play Console: 1989shack - Connected - Testing Only - No production release without Martin
- FlutterFlow Project: 1989shack - Project ID: PRIVATE - Owner: Martin - Team: 1 person - Do NOT invite without Martin
- App Store Apple: 0 - Deferred

## POS - Shopify POS
- PIN: Private - Never in chat, never in GitHub - Owner PIN only - Staff get separate PINs - No refund without Martin