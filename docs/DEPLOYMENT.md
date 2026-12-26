# DEPLOYMENT - 1989SHACK-GAIH - v2.0 - Clean Deploy Only

## Rules
1. Repo MUST BE PRIVATE before any deploy with school/security apps.
2. main = Protected. New work in deploy-clean branch. Never push secrets to main.
3. No .env, no .sql, no passwords, no bypass links, no embedded credentials in any deploy branch.
4. One app = One Render service. CBL cannot break Marketplace. Marketplace cannot break WWI Hub.
5. Auto-deploy: Enabled for now for speed. Manual when live with real money. Martin presses Deploy for production.
6. Every deploy must have: Build succeeds, /api/health returns ok, Homepage loads on phone, No secrets in logs.

## Credential handling
- Copy .env.example to .env and mailu.env.example to mailu.env on the deployment host.
- Replace every placeholder with a unique, randomly generated value before starting services.
- Keep .env and mailu.env local; both are excluded by .gitignore. Never commit them.
- Any credential previously committed to a public repository must be rotated at its issuing service immediately.
- Removing a credential from the current branch does not remove it from Git history. Before treating the repository as clean, review and purge exposed secrets from history, then rotate them again if needed.
- Do not paste credentials into issues, pull requests, logs, or chat.

## Clean Deploy Steps - For Each App
1. Create branch deploy-clean from main - Do NOT change main.
2. In deploy-clean, REMOVE: .env files, .sql files, passwords, default logins, bypass links, embedded credentials, fake camera feeds, fake LNP connection claims.
3. Replace logins with Auth0 only. No hardcoded admin/admin.
4. For LNP: Reports go to api.1989shack.com via HTTPS, never localStorage only. If no real LNP server, show DEMO MODE banner.
5. For AFL/CCTV: Remove camera-network details, simulated feeds. Show placeholder: Camera Feed - Connect Real Camera System Via Martin Approval.
6. For schools: Remove SQL files, remove real student data. Use demo data only, clearly marked DEMO.
7. Deploy one app at a time to its own Render service. Test. Give URL + dashboard link. Martin approves before next app.

## Held Back - DO NOT PUBLISH UNTIL CLEAN + MARTIN APPROVES
- Life International School - Exposed default admin + bypass + SQL
- St. Matthew - Embedded default login + simulated functions
- AFL Security Defense - Embedded credentials + camera-network details + simulated feeds
- LNP Protection - Embedded credentials + citizen reports in localStorage, not real LNP server
- CCTV Protection - Embedded default login

## Live Now - Safe
- WWI Hub - one989shack-gaih.onrender.com - Live
- CBL - one989shack-cbl.onrender.com - Live - Placeholder - Needs Rate Board content
- Marketplace - one989shack-marketplace.onrender.com - Live - Needs real products
