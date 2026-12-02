# Admin API integration checklist

This module is staged, not deployed. The existing Cloudflare production Worker keeps its complete /meldung handling and notification logic.

1. Save the active Worker version and its existing bindings. The GitHub checkpoint is backup-before-admin-v10.
2. In an isolated test database, apply database/schema.sql then database/admin-migration.sql. Run the same migration only once on production after verifying its schema.
3. Add admin.js to the Worker source, import { handleAdmin } from "./admin.js", and dispatch paths starting with /admin/ to handleAdmin(request, env) before existing /meldung routing. Leave all existing submission behavior unchanged.
4. Provide DB, SITE_ORIGIN, ADMIN_PASSWORD, and MAIL_RATE_LIMITER securely in the test Worker. Never copy production secrets into a public repository.
5. Run npm test from worker/ with Node 24 (synthetic SQLite/D1 adapter). Then verify actual Cloudflare staging login, session expiry, protected routes, valid submission and notification independence, filters, status history, notes, archive/trash/restore, CSV and mobile UI with synthetic records.
6. Only after successful staging integration tests, apply the additive migration and deploy the integrated Worker, then publish the frontend. The preview branch is not the live site.

Current local regression test passed. The test adapter is not Cloudflare D1; real integration testing remains required.
