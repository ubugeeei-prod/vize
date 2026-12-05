import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { validateComposite } from './validate.mjs';
import { drivers, profileIds } from './specs.mjs';
const scripts = path.dirname(fileURLToPath(import.meta.url)), id = process.env.COMPOSITE_PROFILE;
assert(profileIds.includes(id));
const raw = process.env.PUBLIC_CUSTODY_PLAN;
assert.equal(createHash('sha256').update(raw).digest('hex'), process.env.PUBLIC_CUSTODY_PLAN_SHA256);
const plan = validateComposite(JSON.parse(raw), { version: process.env.PUBLIC_VERSION, candidate: process.env.RELEASE_CANDIDATE, source: process.env.RELEASE_SOURCE });
const selected = plan.profiles[id];
// Token remains solely in the trusted authentication-driver process. That driver's
// immutable common I/O module closes it over API reads and removes it before children.
const result = spawnSync(process.execPath, [path.join(scripts, drivers[id])], { env: { ...process.env, PUBLIC_CUSTODY_PLAN: selected.text, PUBLIC_CUSTODY_PLAN_SHA256: selected.sha256 }, stdio: 'inherit', timeout: 55 * 60_000 });
assert.ifError(result.error); assert.equal(result.signal, null); process.exitCode = result.status ?? 1;
