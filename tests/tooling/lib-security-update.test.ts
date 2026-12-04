import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root));

void test("the library checkpoint security update changes only the vulnerable dependency pin", () => {
  const transition = JSON.parse(
    read("tests/_fixtures/tooling/lib-security-update/transition.json").toString(),
  );
  assert.equal(transition.nativeAcceptanceCredit, false);
  assert.equal(transition.advisory, "GHSA-hrxw-jjj6-2g2j");
  for (const entry of transition.files) {
    const before = read(entry.before.source);
    const after = read(entry.after.source ?? entry.path);
    for (const [bytes, binding] of [
      [before, entry.before],
      [after, entry.after],
    ] as const) {
      assert.equal(bytes.length, binding.bytes);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), binding.sha256);
    }
    let expected = before.toString().replaceAll("3.4.18", "3.5.0");
    if (entry.path === "pnpm-lock.yaml") {
      expected = expected.replace(
        "sha512-ofe3wI/uNm68HInABYFJYqQxRw1EaKAjNdrFVKqjUY+UZurvNd2L/HuQe097s/4RivWiZyP6tT7aoT8atjfhwg==",
        "sha512-LYC0ZkE8P1V42JsRYTwMdme/2ET8SpOc5AA2eOFjP/IadvRd2fwiT4TVz5vkfy0XUx12aS2UaRkTnfVPNOv9vw==",
      );
    }
    assert.equal(after.toString(), expected);
  }
});
