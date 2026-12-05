import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { artifactPrefixes } from './specs.mjs';
const prefix = artifactPrefixes[process.env.COMPOSITE_PROFILE]; assert(prefix);
const directory = path.join(process.env.RUNNER_TEMP, prefix + '-metadata'); fs.mkdirSync(directory, { recursive: true });
const id = process.env.RAW_ARTIFACT_ID ?? '', digest = (process.env.RAW_ARTIFACT_DIGEST ?? '').replace(/^sha256:/, '');
fs.writeFileSync(path.join(directory, 'remote-raw-artifact.json'), JSON.stringify({ available: /^[1-9]\d*$/.test(id) && /^[a-f0-9]{64}$/.test(digest),
  id, digest: /^[a-f0-9]{64}$/.test(digest) ? 'sha256:' + digest : null, url: process.env.RAW_ARTIFACT_URL ?? null,
  run: process.env.GITHUB_RUN_ID, head: process.env.GITHUB_SHA, profile: process.env.COMPOSITE_PROFILE,
  boundary: 'Service-reported whole raw-artifact ZIP digest. Large archives/providers/raw remain Actions; no local whole ZIP rehash is asserted.' }, null, 2) + '\n');
