This source-only fixture is for genuine public-package acceptance of PR #14413.
It is separate from the Nuxt 4/i18n/types public-consumer receipts.

Run on a fresh hosted Linux runner with Node 24:

```sh
node prepare.mjs 0.843.0
npm install --no-audit --no-fund
npx playwright install --with-deps chromium
node smoke.mjs --baseline
```

For a verified public cut containing the qualified final #14413 head, replace the
exact version and run `node smoke.mjs` without `--baseline`.

The baseline must hydrate and increment the counter, serve `meta-one` on both
client and SSR, then retain `meta-one` after the source edit. Its receipt keeps
`passed: false`. The fixed package must instead reach `meta-two` on client and SSR.
The application server exposes its process ID and per-module random identity;
both must remain unchanged across the edit. Raw HTML, browser errors, process
identity, receipt, public dependency lock and the dev log should be retained.
The `/host` route is a compatibility control: another plugin owns its metadata
through a resolver that runs before Vize and a later loader. Both baseline and
fixed packages must render `host-owned` in the client and SSR. The unpublished
bridge's unguarded loader replaces this metadata; the final guard must preserve
the owner. This compatibility observation is not an old-public known-red case.
Do not overwrite the baseline or treat a diagnostic job's exit status as fixed
acceptance. The original fixture failed the host control on genuine public 0.843.0 (run47495855665): without an authored macro Nuxt3 scanPageMeta removed route.meta. This successor adds a custom authored-fallback macro so the provider value is consumed; fallback output must never count as success. This successor is source-only and has not been run against a genuine public package.
