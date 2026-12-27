# GAIHP Control Plane — Identity Setup

This branch adds the employee/customer identity portal at **https://control.1989shack.com** while preserving the existing GAIHP Factory homepage at the service root and leaving the separate **1989shack.com** public website untouched.

## Application layout

- **public/index.html** — existing GAIHP Factory homepage; retained.
- **public/control/index.html** — GAIHP Control login, customer signup, profile, employee directory and invitation UI.
- **server.js** — hostname-aware routing and versioned identity API.
- The control portal is served at the root path when the request host is control.1989shack.com and is also available at /control/ for staging checks.

## Identity and data model

- Firebase Authentication project: **shack-4649d**.
- Existing Supabase project: **qghpxfmyoypqkkqrfwjl**.
- Existing profiles columns used: firebase_uid, email, display_name, avatar_url, created_at, updated_at.
- Existing user_roles roles used: customer, support, admin, platform_operator, ai_agent.
- Public signup can only create a customer role. Staff invitations assign support. Administrator and Platform Operator privileges are not selectable by users.
- Employee ID is a deterministic display identifier derived from the complete Firebase UID: **1989-EMP-<FIREBASE_UID>**. It is stable for the account but is not a separate HR employee number.
- No database migration is included. Department, job title, legal/employment status, HR employee number, invitation ledger, and durable audit events need an explicitly approved schema extension.

## Required Render environment variables

Set these as service secrets/configuration in Render. Never commit their values.

| Variable | Purpose |
| --- | --- |
| FIREBASE_PROJECT_ID | shack-4649d |
| FIREBASE_SERVICE_ACCOUNT_JSON | Firebase Admin service account JSON; server-only secret |
| FIREBASE_WEB_API_KEY | Firebase web app API key; public Firebase config, supplied by the server config endpoint |
| FIREBASE_APP_ID | Firebase web app ID |
| FIREBASE_AUTH_DOMAIN | Usually shack-4649d.firebaseapp.com |
| SUPABASE_URL | https://qghpxfmyoypqkkqrfwjl.supabase.co |
| SUPABASE_SERVICE_ROLE_KEY | Supabase service-role key; server-only secret |
| SMTP_URL | SMTP connection URL for employee invitation delivery |
| INVITE_FROM | Verified sender address for employee invitations |
| APP_LOGIN_URL | https://control.1989shack.com |
| CONTROL_HOST | control.1989shack.com |
| GAIHP_BOOTSTRAP_ADMIN_EMAIL | One-time, exact email allowed to claim initial admin access |
| CORS_ORIGINS | Optional comma-separated additional exact origins; leave unset for same-origin only |

FIREBASE_MESSAGING_SENDER_ID is optional. Firebase web configuration is public, but service-account JSON and the Supabase service-role key are secrets.

## Firebase Console checklist

1. Confirm the Firebase project is shack-4649d.
2. Register a Firebase Web App and copy its API key and App ID into the Render environment.
3. Enable Email/Password sign-in.
4. Add control.1989shack.com to Firebase Authentication authorized domains.
5. Configure email verification and password-reset templates.
6. Keep employee invitation email verification enabled.
7. Configure MFA/Identity Platform separately before requiring MFA for privileged users.

## Supabase checklist

1. Confirm Firebase is enabled as a Third-Party Auth provider for project qghpxfmyoypqkkqrfwjl with Firebase Project ID shack-4649d.
2. Preserve the existing restrictive RLS policies and verify issuer/audience checks.
3. Keep the service-role key only in Render. The browser never receives it.
4. Test with a customer account and a staff account before production use.

## Initial administrator bootstrap

The live user_roles table was inspected and currently has no role rows. Set GAIHP_BOOTSTRAP_ADMIN_EMAIL to the exact verified email for the initial company administrator. That verified Firebase account can then use the one-time bootstrap action. The API refuses bootstrap after an admin role exists. Remove the environment variable after successful bootstrap.

## Deploying the subdomain

The code does not change DNS or Render settings. Before attaching the domain:

1. Deploy this branch to a staging Render service, or review and merge the pull request after all required checks pass.
2. Add control.1989shack.com as a custom domain to the intended Render service.
3. Obtain the exact DNS target shown by Render and add the corresponding CNAME at the authoritative DNS provider. Do not assume the wildcard A record is sufficient.
4. Preserve existing mail and verification records; verify TLS and HTTPS before enabling sign-in.
5. Test https://control.1989shack.com/api/v1/health, signup, email verification, password reset, login, staff invitation, and server-side authorization.

Use **npm install** (not npm ci) for this draft until package-lock.json is regenerated and committed from the updated dependency manifest. Node.js 20 or newer is required.

## API routes

- GET /api/v1/config — public Firebase web config (no service secrets).
- GET /api/v1/health — configuration readiness booleans.
- POST /api/v1/auth/signup — authenticated Firebase signup bootstrap; customer role only.
- GET /api/v1/auth/session — verify Firebase token, sync profile, return server-read roles.
- POST /api/v1/auth/bootstrap-admin — one-time email-gated initial admin bootstrap.
- GET /api/v1/admin/users — verified admin employee/user directory.
- POST /api/v1/admin/staff-invitations — verified admin invitation; always assigns Staff (support) role.

The API verifies Firebase ID tokens with revocation checks. It never trusts role values from the browser. Rate limiting is process-local and suitable only for a single Render instance; use a shared store before horizontal scaling.

## Known scope limits

This is the first functional integration layer, not a claim of production launch. No live Firebase web config, service-account secret, Supabase service key, SMTP sender, bootstrap email, DNS, custom-domain attachment, or deployment was available to verify in this code pass. Employee HR fields and durable audit history are not included because they require a schema change approval.
