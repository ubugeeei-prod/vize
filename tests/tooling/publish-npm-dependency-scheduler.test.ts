import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";

import {
  prerequisitePublishFlags,
  type NpmPublication,
} from "../../tools/support/release/publish_npm_package_dirs/dependencies.ts";
import { publishReadyPackages } from "../../tools/support/release/publish_npm_package_dirs/scheduler.ts";

const plan: NpmPublication[] = [
  { name: "provider", directory: "/provider", prerequisites: [], dependents: [1] },
  { name: "dependent", directory: "/dependent", prerequisites: [0], dependents: [] },
  { name: "independent", directory: "/independent", prerequisites: [], dependents: [] },
];

test("a ready dependent starts before an unrelated publisher finishes", async () => {
  const provider = Promise.withResolvers<number>();
  const independent = Promise.withResolvers<number>();
  const started: string[] = [];
  const run = publishReadyPackages(
    plan,
    2,
    (item) => {
      started.push(item.name);
      return item.name === "provider"
        ? provider.promise
        : item.name === "independent"
          ? independent.promise
          : Promise.resolve(0);
    },
    () => assert.fail("no package should be blocked"),
  );
  await setImmediate();
  assert.deepEqual(started, ["provider", "independent"]);
  provider.resolve(0);
  await setImmediate();
  assert(started.includes("dependent"));
  independent.resolve(0);
  assert.deepEqual(await run, ["published", "published", "published"]);
});

test("publisher exceptions block dependents and retain independent success", async () => {
  const started: string[] = [];
  const blocked: string[] = [];
  const states = await publishReadyPackages(
    plan,
    2,
    async (item) => {
      started.push(item.name);
      if (item.name === "provider") throw new Error("registry failure");
      return 0;
    },
    (item) => blocked.push(item.name),
  );
  assert.deepEqual(states, ["failed", "blocked", "published"]);
  assert.deepEqual(started.sort(), ["independent", "provider"]);
  assert.deepEqual(blocked, ["dependent"]);
});

test("prerequisite flags require visibility and failure checks without rewriting option values", () => {
  const flags = [
    "--provenance",
    "--no-wait",
    "--ignore-failure",
    "--retries",
    "2",
    "--delay",
    "3",
    "--prepared",
  ];
  assert.deepEqual(prerequisitePublishFlags(flags, false), flags);
  assert.deepEqual(prerequisitePublishFlags(flags, true), [
    "--provenance",
    "--retries",
    "2",
    "--delay",
    "3",
    "--prepared",
  ]);
  assert.deepEqual(prerequisitePublishFlags(["--delay", "--no-wait"], true), [
    "--delay",
    "--no-wait",
  ]);
});
