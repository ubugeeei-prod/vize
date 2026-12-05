import fs from 'node:fs';
import path from 'node:path';

delete process.env.GH_TOKEN; delete process.env.GITHUB_TOKEN;
const root = path.join(process.env.RUNNER_TEMP, 'go-companion-metadata');
fs.mkdirSync(root, { recursive: true });
const id = process.env.PROVIDER_ARTIFACT_ID ?? '';
const digest = process.env.PROVIDER_ARTIFACT_DIGEST ?? '';
const url = process.env.PROVIDER_ARTIFACT_URL ?? '';
const available = /^\d+$/.test(id) && /^(?:sha256:)?[0-9a-f]{64}$/.test(digest);
const qualificationFile = path.join(root, 'qualification.json');
const qualification = fs.existsSync(qualificationFile) ? JSON.parse(fs.readFileSync(qualificationFile, 'utf8')) : { qualified: false, state: 'producer-did-not-run' };
const result = { available, artifactId: id || null, artifactUrl: url || null, artifactDigest: available ? 'sha256:' + digest.replace(/^sha256:/, '') : digest || null, qualifiedProviderBytes: qualification.qualified === true, consumerRequirement: 'Require available=true and qualified=true, authenticate artifact ZIP digest and bundle SHA, then exact extracted binary and adjacent library hashes before hosted execution. Never use this provider as a Vize product artifact.' };
fs.writeFileSync(path.join(root, 'provider-artifact-link.json'), JSON.stringify(result, null, 2) + '\n');
if (qualification.qualified && !available) { console.error('Qualified provider upload identity is unavailable'); process.exitCode = 1; }
