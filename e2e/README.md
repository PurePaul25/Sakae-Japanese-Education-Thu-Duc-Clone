# Local E2E Test Credentials Setup

Playwright E2E tests and local fixture seeding do **not** store hardcoded passwords in Git.

## Setup

1. Copy `.env.e2e.example` to `.env.e2e.local` (already gitignored):
   ```powershell
   Copy-Item .env.e2e.example .env.e2e.local
   ```
2. Set strong local-only passwords in `.env.e2e.local`:
   - `E2E_USER_A_PASSWORD`
   - `E2E_USER_B_PASSWORD`
   - `E2E_USER_P382_PASSWORD` (only needed for `phase382-closure.spec.js`)
3. Seed local PostgreSQL test fixtures (`sakae_test` on `localhost:5433` only):
   ```powershell
   $env:TEST_DATABASE_URL="postgresql://postgres:postgres_test@localhost:5433/sakae_test?schema=public"
   node ..\..\Sakae_backend\sakae-japanese-api\scripts\seed-local-e2e-fixtures.js
   ```
   `seed-local-e2e-fixtures.js` reads the same `.env.e2e.local` (or exported env vars).
4. Start the local test backend on port `3001`:
   ```powershell
   $env:TEST_DATABASE_URL="postgresql://postgres:postgres_test@localhost:5433/sakae_test?schema=public"
   $env:PORT="3001"
   $env:FRONTEND_URL="http://localhost:5173"
   node ..\..\Sakae_backend\sakae-japanese-api\scripts\start-local-test-backend.js
   ```
5. Run Playwright E2E:
   ```powershell
   $env:TEST_DATABASE_URL="postgresql://postgres:postgres_test@localhost:5433/sakae_test?schema=public"
   $env:E2E_API_URL="http://localhost:3001/api/v1"
   $env:E2E_BASE_URL="http://localhost:5173"
   npx playwright test
   ```

If any required credential variable is missing, seeding and Playwright fail immediately with an explicit setup error — there is no fallback password.
