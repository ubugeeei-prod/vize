import fs from 'node:fs';
import path from 'node:path';
const directory = path.join(process.env.RUNNER_TEMP, 'public-three-profile-metadata');
fs.mkdirSync(directory, { recursive: true });
const id = process.env.RAW_ARTIFACT_ID ?? '', rawDigest = process.env.RAW_ARTIFACT_DIGEST ?? '', digest = rawDigest.replace(/^sha256:/, '');
fs.writeFileSync(path.join(directory, 'remote-raw-artifact.json'), JSON.stringify({ available: /^[1-9]\d*$/.test(id) && /^[a-f0-9]{64}$/.test(digest), id, rawDigest, digest: /^[a-f0-9]{64}$/.test(digest) ? 'sha256:' + digest : null, url: process.env.RAW_ARTIFACT_URL ?? null, run: process.env.GITHUB_RUN_ID, head: process.env.GITHUB_SHA, scope: 'Large raw remains in Actions. Service-reported whole ZIP digest; consuming a ZIP later requires rehashing its actual bytes.' }, null, 2) + '\n');
