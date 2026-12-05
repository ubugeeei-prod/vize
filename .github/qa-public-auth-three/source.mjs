import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { github, download, identity, read, save, unpack } from './io.mjs';
import { sha, uniqueMember as one, validateArtifact, validateProducer, validateReleaseRun, validateSource, validateTagReference } from './validate.mjs';
export async function artifact(scripts, evidence, expected, runId, head, prefix) {
  const api = await github(`repos/ubugeeei-prod/vize/actions/artifacts/${expected.id}`, path.join(evidence, prefix + '.artifact.json'));
  validateArtifact(api, expected, runId, head);
  const archive = path.join(evidence, prefix + '.zip');
  const bytes = await download(api.archive_download_url, archive, 512 * 1024 * 1024, true);
  assert.equal(bytes.length, api.size_in_bytes); assert.equal(sha(bytes), expected.zipSha256);
  const directory = path.join(evidence, prefix + '-unpacked');
  const members = unpack(scripts, evidence, prefix + '-unpack', 'zip', archive, directory);
  return { api, archive: identity(archive), directory, members };
}
export async function authenticateSource(scripts, evidence, plan, pins) {
  const tagReference = await github(`repos/ubugeeei-prod/vize/git/ref/tags/v${plan.version}`, path.join(evidence, 'tag-reference.json'));
  const annotatedTags = [];
  let object = tagReference.object;
  while (object?.type === 'tag') {
    assert(annotatedTags.length < 8, 'Annotated tag depth limit');
    assert.match(object.sha, /^[a-f0-9]{40}$/);
    assert(!annotatedTags.some(tag => tag.sha === object.sha), 'Repeated annotated tag');
    const tag = await github(`repos/ubugeeei-prod/vize/git/tags/${object.sha}`, path.join(evidence, `tag-annotation-${annotatedTags.length}.json`));
    annotatedTags.push(tag); object = tag.object;
  }
  const resolvedTag = validateTagReference(tagReference, annotatedTags, plan);
  const commit = await github(`repos/ubugeeei-prod/vize/commits/${resolvedTag.commit}`, path.join(evidence, 'tag-commit.json'));
  const comparisons = {};
  for (const [name, ancestor] of Object.entries(pins.requiredAncestors)) {
    comparisons[name] = await github(`repos/ubugeeei-prod/vize/compare/${ancestor}...${plan.source}`, path.join(evidence, `ancestor-${name}.json`));
  }
  validateSource(commit, comparisons, plan, pins.requiredAncestors);
  const run = await github(`repos/ubugeeei-prod/vize/actions/runs/${plan.release.runId}`, path.join(evidence, 'official-release-run.json'));
  validateReleaseRun(run, plan);
  const producerArchive = await artifact(scripts, evidence, plan.release.artifacts.producerSource, plan.release.runId, plan.release.workflowHead, 'producer-source');
  const producerMember = one(producerArchive.members, 'producer-candidate.json');
  const producer = read(path.join(producerArchive.directory, producerMember.path));
  const nativeArchive = await artifact(scripts, evidence, plan.release.artifacts.bindings, plan.release.runId, plan.release.workflowHead, 'official-linux-bindings');
  const receiptMember = one(nativeArchive.members, 'build-receipt.x86_64-unknown-linux-gnu.json');
  const nativeReceipt = read(path.join(nativeArchive.directory, receiptMember.path));
  validateProducer(producer, nativeReceipt, plan);
  const imageMember = one(nativeArchive.members, nativeReceipt.nodeFile);
  const image = path.join(nativeArchive.directory, imageMember.path), imageBytes = fs.readFileSync(image);
  assert.equal(imageBytes.length, nativeReceipt.bytes); assert.equal(sha(imageBytes), nativeReceipt.sha256);
  assert(imageBytes.includes(Buffer.from(nativeReceipt.nativeBuildToken)));
  const cliMember = one(nativeArchive.members, 'vize-linux-x64-gnu');
  const cli = path.join(nativeArchive.directory, cliMember.path);
  const manifest = await github(`repos/ubugeeei-prod/vize/contents/npm/native/package.json?ref=${plan.candidate}`, path.join(evidence, 'tagged-native-manifest.json'));
  assert.equal(manifest.sha, producer.nativeManifestGitBlob);
  assert.equal(manifest.encoding, 'base64');
  const packageJson = JSON.parse(Buffer.from(manifest.content.replace(/\s/g, ''), 'base64'));
  assert.equal(packageJson.name, '@vizejs/native'); assert.equal(packageJson.version, plan.version);
  const source = { tag: commit.sha, tagReference: resolvedTag, annotatedTags, soleParent: commit.parents[0].sha, producer, nativeReceipt, image: identity(image), cli: identity(cli), requiredAncestors: pins.requiredAncestors, ancestorGatePassed: true,
    custodyBoundary: 'Actual official main Release producer record binds candidate/source; native build receipt binds the NAPI image. Standalone CLI shares the exact official native-job artifact and is byte-matched to npm; it has no separate CLI producer receipt. Registry SRI is observed separately, never invented as an official producer field.' };
  save(path.join(evidence, 'source-authentication.json'), source); return source;
}
