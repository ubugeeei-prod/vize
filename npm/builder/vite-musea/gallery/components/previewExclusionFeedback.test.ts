import assert from "node:assert/strict";
import test from "node:test";
import { readPreviewExclusionFeedback } from "./previewExclusionFeedback.ts";

const origin = "http://musea.test";
const frame = {};
const names = new Set(["scope.name", "onLabel", "constructor", "__proto__"]);
const event = (excluded: unknown, requestId = 7) => ({
  origin,
  source: frame,
  data: { type: "musea:props-excluded", payload: { requestId, names: excluded } },
});

void test("feedback retains exact runtime names without inferring palette declarations", () => {
  assert.deepEqual(readPreviewExclusionFeedback(event(["scope.name"]), origin, frame, 7, names), [
    "scope.name",
  ]);
  assert.deepEqual(readPreviewExclusionFeedback(event([]), origin, frame, 7, names), []);
  assert.deepEqual(
    readPreviewExclusionFeedback(event(["constructor", "__proto__"]), origin, frame, 7, names),
    ["constructor", "__proto__"],
  );
});

void test("feedback ignores stale requests, foreign frames and foreign origins", () => {
  const valid = event(["scope.name"]);
  assert.equal(
    readPreviewExclusionFeedback(event(["scope.name"], 6), origin, frame, 7, names),
    undefined,
  );
  assert.equal(
    readPreviewExclusionFeedback({ ...valid, source: {} }, origin, frame, 7, names),
    undefined,
  );
  assert.equal(
    readPreviewExclusionFeedback(
      { ...valid, origin: "https://other.test" },
      origin,
      frame,
      7,
      names,
    ),
    undefined,
  );
  assert.equal(
    readPreviewExclusionFeedback({ ...valid, source: null }, origin, null, 7, names),
    undefined,
  );
});

void test("feedback rejects malformed, duplicate and never-sent names", () => {
  for (const excluded of [null, "scope.name", [1], ["not-sent"], ["scope.name", "scope.name"]]) {
    assert.equal(readPreviewExclusionFeedback(event(excluded), origin, frame, 7, names), undefined);
  }
  for (const data of [
    null,
    {},
    { type: "other" },
    { type: "musea:props-excluded", payload: null },
  ]) {
    assert.equal(
      readPreviewExclusionFeedback({ origin, source: frame, data }, origin, frame, 7, names),
      undefined,
    );
  }
});
