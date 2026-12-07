# RENDER - 1989SHACK-GAIH - v2.0

## Workspace
- Workspace: Martin M Sheriff's Workspace
- Connection: Render GitHub Integration OAuth - NOT SSH Deploy Key
- Existing Services: DO NOT MODIFY

## Services
- 1989SHACK-GAIH - WWI Hub - Node.js Express - Frankfurt - Free - Live: one989shack-gaih.onrender.com - Branch: main - Build: npm install - Start: npm start - Commit: 6309b0c - Auto-deploy: Enabled for now
- CBL - Node.js - Frankfurt - Live: one989shack-cbl.onrender.com - Branch: main - Auto-deploy: Enabled
- Marketplace - Node.js - Frankfurt - Live: one989shack-marketplace.onrender.com - Branch: main - Auto-deploy: Enabled
- API - api.1989shack.com - To be created - Node.js Express - Frankfurt - Branch: main

## Environment Variables - In Render Only, Never In Chat, Never In Code
- NODE_ENV = production
- API_BASE = https://api.1989shack.com/v1
- NEVER: Supabase service_role, Stripe secret live, Shopify Admin token, S3 root secret, Cloudflare Global API Key in chat or code

## Health Checks
- WWI Hub: one989shack-gaih.onrender.com/api/health - Must return ok
- CBL: one989shack-cbl.onrender.com/api/health - Must return ok
- Marketplace: one989shack-marketplace.onrender.com/api/health - Must return ok
- API: api.1989shack.com/v1/health - Must return ok - After Cloudflare Active

## Custom Domains - After Cloudflare Active Only
- 1989shack.com -> Render WWI Hub
- api.1989shack.com -> Render API
- Do NOT add custom domains until Aruba.it Ticket 19313954A completes + Cloudflare Status = Active