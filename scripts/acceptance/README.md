# Full original-Laravel migration acceptance (opt-in)

This suite runs the real frontend domain functions against the complete original Laravel HTTP kernel, middleware and SQLite fixture. It is separate from `npm test`; it never targets a configurable public API.

Requirements: Node 24+, PHP 8.2 with the locked backend dependencies, and the `tests/http-isolated` harness at backend draft commit `a8ae3c387208e8dc869c39ec704702482551cf4c`. Bootstrap its database using that harness's documented setup. Start its router on `127.0.0.1:5193` with `XBOARD_HTTP_ISOLATED=1`.

PowerShell, from this repository:

```powershell
$env:XBOARD_ACCEPTANCE='isolated-v24'
$env:XBOARD_ACCEPTANCE_BACKEND='C:/absolute/path/to/xboard-preservation'
$env:XBOARD_ACCEPTANCE_PHP='C:/absolute/path/to/php.exe'
npx vitest run --config scripts/acceptance.config.mts
```

The explicit PHP fixture checks `testing` plus SQLite after loading only the isolated bootstrap. It seeds synthetic `v24*@fixture.invalid` users, a plan/group/order/ticket, creates nonempty usage records and nonzero node counters. Real user redemption and reward delivery are not exercised. The API origin and secure path are fixed to loopback and `http-fixture-v23`; no real domain, password, database, payment gateway or mail transport is used. Laravel mail remains its array transport.

Eleven groups cover F01 and V01–V10. The suite imports the real frontend operations and requires write acknowledgement followed by actual API readback. It records method/path/status only in `../v24-full-http-evidence.json`; no headers, payload secrets, tokens or response bodies are recorded. Each run replaces that evidence, so a filtered `-t` run is partial evidence.

The tiny stored ZIP fixtures contain our own synthetic PHP plugin restricted to `app()->environment('testing')`. Their source is in `fixtures/v24-build-plugin.py`; rebuild using Python 3. The plugin has no migrations, network calls or external resources. Acceptance uploads versions 1 and 2, exercises version1 CRUD, and removes the plugin through the original disable/uninstall/delete APIs. A failed lifecycle run intentionally stops and requires inspection rather than blindly retrying or deleting files. Successful full runs can be repeated; synthetic history remains in the isolated database.

V11 size/failure contracts run in `npm test`; browser interaction and original-admin comparison are recorded separately in `docs/phase-twenty-four.md`. This SQLite/file run does not claim MySQL/Redis load benchmarks, production plugin compatibility, real SMTP/Telegram delivery, live payment collection, Node connections or deployment.
