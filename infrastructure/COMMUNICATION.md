# COMMUNICATION - 1989SHACK-GAIH - v2.0 - How Systems Talk

## Rule 1: Single Door
All apps -> api.1989shack.com -> Providers
No app -> Supabase directly, No app -> Stripe directly, No app -> Shopify Admin directly

## Rule 2: Every Request Carries
- Authorization: Auth0 JWT
- Correlation ID: For tracing - Every log has same ID
- Store ID: For Shopify / Marketplace - store_id required
- Idempotency Key: For payments, refunds, webhooks - No double charge

## Flows

### A. User Login
Phone App / Website -> api.1989shack.com/auth/login -> Auth0 verifies -> API returns JWT -> App stores JWT -> App calls API with JWT

### B. Shop Product
Marketplace App -> GET api.1989shack.com/v1/products?store_id=store_a -> API -> Shopify Store A -> API returns products -> App shows products

### C. Checkout
User taps Checkout -> App -> POST api.1989shack.com/v1/orders {store_id, cart, idempotency_key} -> API creates order in Supabase + Shopify -> API -> Stripe creates payment -> API -> Pipedrive creates Deal -> API returns order + payment link -> User pays

### D. WWI Ad Request
Company fills Ad Form -> POST api.1989shack.com/v1/wwi/ads {org, days, budget} -> API -> Supabase wwi_ads PENDING + Pipedrive Deal PENDING -> Martin approves in Pipedrive -> Company pays via WWI Pay -> API marks PAID + APPROVED -> Ad goes live

### E. WWI Star Application
User applies for Star -> POST api.1989shack.com/v1/wwi/star {name, id_type, proof} -> API -> Supabase PENDING + Pipedrive Lead -> Martin verifies ID -> User pays Star Fee -> API marks VERIFIED + GOLD STAR -> Star shows on site

### F. CBL Rate Update
Martin ONLY -> POST api.1989shack.com/v1/cbl/rate {rate_L$, date, source=CBL} -> API -> Supabase cbl_rates -> WWI Hub + CBL App + WWI Pay read latest rate -> All payments show rate + date used

### G. Citizen Report - LNP - HOLD - DEMO ONLY
LNP App -> POST api.1989shack.com/v1/lnp/reports -> API -> Supabase - NEVER localStorage only - If no real LNP server, show DEMO MODE banner - Reports Not Sent To Real LNP Yet - DO NOT claim real LNP connection until approved by LNP

### H. Webhooks - Inbound
Shopify webhook -> POST api.1989shack.com/webhooks/shopify - Verify signature - Store event in webhook_events - Process idempotently
Stripe webhook -> POST api.1989shack.com/webhooks/stripe - Verify signature - Update payment status - No duplicate

## Error Handling
- API returns structured errors: {code, message, correlation_id}
- App shows friendly message, not stack trace
- All critical errors -> audit_logs + alert to Martin
- No secrets in error messages

## Low Data Rule - Liberia First
- Text first, images compressed, no auto-play video
- Homepage < 500KB - Works on 4G, 3G, slow network
- Every page must load in < 3 seconds on 4G