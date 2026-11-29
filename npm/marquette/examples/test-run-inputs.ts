/** Canonical documentation inputs; these historical sample records do not admit a current release. */
import type { TestRunEvidence } from "@vizejs/marquette/test-run";
import type { TestRunCandidate } from "@vizejs/marquette/test-run/admission";
import type { TestRunCheck } from "@vizejs/marquette/test-run/check";
import type { TestRunTransition } from "@vizejs/marquette/test-run/transition";

export const rawEvidence = {
  "format": "vize.test-run.evidence",
  "formatVersion": 1,
  "id": "run-2026-07-21.001",
  "application": "example",
  "environment": "production",
  "contractFingerprint": "1111111111111111111111111111111111111111111111111111111111111111",
  "sourceRevision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "release": "0.298.0",
  "artifact": {
    "id": "web-bundle",
    "fingerprint": "2222222222222222222222222222222222222222222222222222222222222222",
    "sizeBytes": 4096,
  },
  "startedAt": "2026-07-21T00:00:00.000Z",
  "completedAt": "2026-07-21T00:10:00.000Z",
  "validUntil": "2026-07-28T00:10:00.000Z",
  "runner": {
    "identity": "ci.runner-1",
    "authenticationEvidence": {
      "reference": "sha256:3333333333333333333333333333333333333333333333333333333333333333",
      "fingerprint": "3333333333333333333333333333333333333333333333333333333333333333",
    },
    "isolation": "ephemeral",
    "invocationFingerprint": "4444444444444444444444444444444444444444444444444444444444444444",
    "environmentEvidence": {
      "reference": "sha256:5555555555555555555555555555555555555555555555555555555555555555",
      "fingerprint": "5555555555555555555555555555555555555555555555555555555555555555",
    },
    "environmentFingerprint": "6666666666666666666666666666666666666666666666666666666666666666",
  },
  "selection": {
    "targetIds": ["server", "web"],
    "suiteIds": ["contract", "unit"],
  },
  "targets": [
    {
      "id": "web",
      "kind": "web",
      "environment": "production",
    },
    {
      "id": "server",
      "kind": "server",
      "environment": "production",
    },
  ],
  "suites": [
    {
      "id": "unit",
      "targetId": "web",
      "kind": "unit",
      "shardIndex": 2,
      "shardCount": 2,
      "outcome": "passed",
      "passed": 64,
      "failed": 0,
      "skipped": 0,
      "retries": 0,
      "durationMs": 30500,
      "invocationFingerprint": "7777777777777777777777777777777777777777777777777777777777777777",
      "report": {
        "reference": "sha256:8888888888888888888888888888888888888888888888888888888888888888",
        "fingerprint": "8888888888888888888888888888888888888888888888888888888888888888",
      },
      "log": {
        "reference": "sha256:9999999999999999999999999999999999999999999999999999999999999999",
        "fingerprint": "9999999999999999999999999999999999999999999999999999999999999999",
      },
    },
    {
      "id": "contract",
      "targetId": "server",
      "kind": "contract",
      "shardIndex": 1,
      "shardCount": 1,
      "outcome": "passed",
      "passed": 18,
      "failed": 0,
      "skipped": 0,
      "retries": 0,
      "durationMs": 42000,
      "invocationFingerprint": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "report": {
        "reference": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "fingerprint": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      },
      "log": {
        "reference": "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        "fingerprint": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      },
    },
    {
      "id": "unit",
      "targetId": "web",
      "kind": "unit",
      "shardIndex": 1,
      "shardCount": 2,
      "outcome": "passed",
      "passed": 56,
      "failed": 0,
      "skipped": 0,
      "retries": 0,
      "durationMs": 31000,
      "invocationFingerprint": "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
      "report": {
        "reference": "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
        "fingerprint": "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      },
      "log": {
        "reference": "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
        "fingerprint": "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
      },
    },
  ],
  "verification": {
    "verifier": "release.verifier",
    "completedAt": "2026-07-21T00:11:00.000Z",
    "outcome": "accepted",
    "targetCount": 2,
    "suiteCount": 3,
    "passed": 138,
    "failed": 0,
    "skipped": 0,
    "retries": 0,
    "evidence": {
      "reference": "sha256:0000000000000000000000000000000000000000000000000000000000000000",
      "fingerprint": "0000000000000000000000000000000000000000000000000000000000000000",
    },
  },
} as const satisfies TestRunEvidence;

export const candidate = {
  "application": "example",
  "artifactFingerprint": "2222222222222222222222222222222222222222222222222222222222222222",
  "contractFingerprint": "1111111111111111111111111111111111111111111111111111111111111111",
  "environment": "production",
  "release": "0.298.0",
  "sourceRevision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
} as const satisfies TestRunCandidate;

export const retainedCheck = {
  "candidate": {
    "application": "example",
    "artifactFingerprint": "2222222222222222222222222222222222222222222222222222222222222222",
    "contractFingerprint": "1111111111111111111111111111111111111111111111111111111111111111",
    "environment": "production",
    "release": "0.298.0",
    "sourceRevision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  },
  "evidence": "test-run:05d50948dac24df4c92e3ab6c67d96461fced0f28373d06e9a06755b2a40a85b",
  "format": "vize.test-run.check",
  "formatVersion": 1,
  "observedAt": "2026-07-21T00:12:00.000Z",
  "observer": "release.gate",
} as const satisfies TestRunCheck;

export const nextTransition = {
  "accepted": ["test-run:05d50948dac24df4c92e3ab6c67d96461fced0f28373d06e9a06755b2a40a85b"],
  "candidate": {
    "application": "example",
    "artifactFingerprint": "2222222222222222222222222222222222222222222222222222222222222222",
    "contractFingerprint": "1111111111111111111111111111111111111111111111111111111111111111",
    "environment": "production",
    "release": "0.298.0",
    "sourceRevision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  },
  "decidedAt": "2026-07-21T00:12:00.000Z",
  "decision": {
    "allowed": true,
    "denialCodes": [],
    "diagnostics": [],
  },
  "evidence": "test-run:05d50948dac24df4c92e3ab6c67d96461fced0f28373d06e9a06755b2a40a85b",
  "format": "vize.test-run.transition",
  "formatVersion": 1,
  "previous": null,
  "sequence": 1,
} as const satisfies TestRunTransition;

export const now = "2026-07-22T00:00:00.000Z";
export const chainTip = null;
export const expectedAdmissionId =
  "test-run:05d50948dac24df4c92e3ab6c67d96461fced0f28373d06e9a06755b2a40a85b";
