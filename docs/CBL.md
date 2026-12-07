# CBL - Central Bank of Liberia - Rate Board - v2.0
# App: one989shack-cbl.onrender.com - Owner: Martin M Sheriff

## Purpose
CBL App is the Rate Board for WWI Pay. It shows the REAL CBL rate, updated by Martin daily. No fake rates. No auto-scraped unverified rates.

## Display
- Today's CBL Rate: L$ ___ = $1 USD
- Date: Dec __, 2026
- Source: Central Bank of Liberia - Updated by Martin M Sheriff
- Calculator: Type USD -> Shows L$, Type L$ -> Shows USD
- History: Rate yesterday, rate last week

## Rules
- Only Martin updates rate - POST /v1/cbl/rate {rate_L$, date, source=CBL}
- Rate must show date + source on every page that uses it
- WWI Pay must use latest rate from CBL App, not hardcoded rate
- If rate is > 24h old, show warning: Rate may be outdated - Updated on [date]
- Never show rate without date

## API
- GET /v1/cbl/rate - Get latest rate
- POST /v1/cbl/rate - Martin only - Update rate