# GAIHP Control Plane — Identity Setup

This branch adds the employee/customer identity portal at **https://control.1989shack.com** while preserving the GAIHP Factory homepage at the service root. The separate **1989shack.com** repository receives a public-facing entry page in its own reviewable pull request; it does not contain private HR data or authenticated HR workflows.

## Application layout

- **public/index.html** — existing GAIHP Factory homepage; retained.
- **public/control/index.html** — GAIHP Control login, customer signup, profile, HR employee register, organization structure, invitation register and audit history UI.
- **server.js** — hostname-aware routing and versioned identity API.
- The control portal is served at the root path when the request host is control.1989shack.com and is also available at /control/ for staging checks.

## Identity and data model

- Firebase Authentication project: **shack-4649d**.
- Existing Supabase project: **qghpxfmyoypqkkqrfwjl**.
- Existing profiles columns used: firebase_uid, email, display_name, avatar_url, created_at, updated_at.
- Existing user_roles roles used: customer, support, admin, platform_operator, ai_agent.
- Public signup can only create a customer role. Staff invitations assign support. Administrator and Platform Operator privileges are not selectable by users.
- Permanent employee numbers are generated from a database sequence in the format **1989-EMP-000001** and are immutable; they are not derived from Firebase UIDs.
- The HR schema is applied in Supabase and versioned in four migrations matching the live migration history: `20261227043505_gaihp_hr_employee_identity_management.sql`, `20261227043559_gaihp_hr_automatic_audit_events.sql`, `20261227044025_gaihp_hr_job_title_creator_audit.sql`, and `20261227044521_gaihp_hr_employment_history_audit.sql`. They add departments, job titles, employee records, employment history, invitation records, and an append-only HR security audit log.
- Employee login identities remain Firebase UIDs linked to `profiles.firebase_uid`; a person may have an HR record before a Firebase login exists.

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
4. HR tables have RLS enabled and forced. `anon` and `authenticated` have no table grants; the server-side `service_role` has scoped read/write permissions, with no update/delete access to employment history or audit records.
5. Test with a customer account, an invited employee and an administrator before production use.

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
- GET /api/v1/admin/hr/departments and POST /api/v1/admin/hr/departments — list/create departments.
- GET /api/v1/admin/hr/job-titles and POST /api/v1/admin/hr/job-titles — list/create job titles.
- GET /api/v1/admin/hr/employees and POST /api/v1/admin/hr/employees — list/create permanent HR identities.
- PATCH /api/v1/admin/hr/employees/:id — update department, title, manager, employment status/type, dates and work details; changes are recorded in employment history.
- GET /api/v1/admin/hr/employees/:id/history — view append-only employment history for one employee.
- POST /api/v1/admin/hr/employees/:id/invite — create Firebase login, send verification/password setup links and persist invitation record; Staff (`support`) role is activated only after the employee verifies their email, accepts the invitation and reaches the HR start date; non-active employment states remove Staff access on the next verified session.
- GET /api/v1/admin/hr/invitations and POST /api/v1/admin/hr/invitations/:id/revoke — view/revoke invitations.
- GET /api/v1/admin/hr/audit — view append-only HR security history.
- POST /api/v1/admin/staff-invitations — deprecated; returns HTTP 410 and directs administrators to create an HR employee record first.

The API verifies Firebase ID tokens with revocation checks. It never trusts role values from the browser. Rate limiting is process-local and suitable only for a single Render instance; use a shared store before horizontal scaling.

## Known scope limits

This is the first functional integration layer, not a claim of production launch. No live Firebase web config, service-account secret, Supabase service key, SMTP sender, bootstrap email, DNS, custom-domain attachment, or deployment was available to verify in this code pass. Firebase Email/Password provider and authorized domain still need to be enabled in the Firebase Console; Staff role activation waits for verified invitation acceptance and the employee start date; non-active employment states remove Staff access on the next verified session. MFA is not yet enforced by the API. The database schema is live, but full end-to-end employee onboarding remains blocked until the server secrets and Firebase/SMTP settings are configured and tested. The existing `public.posts`, `public.post_likes`, and `public.comments` tables were also found with RLS disabled; they are outside this HR change and were not modified.
