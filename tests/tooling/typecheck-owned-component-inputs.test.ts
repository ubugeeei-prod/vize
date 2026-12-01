import assert from "node:assert/strict";
import { test } from "node:test";
import { generateComponentInputProject } from "../../tools/benchmarks/scripts/typecheck-owned-component-inputs.ts";
import { selectOwnedWorkloads } from "../../tools/benchmarks/scripts/typecheck-owned-pair-projects.ts";

test("component-input scaling keeps both SFCs and its independent diagnostic control", () => {
  for (const count of [128, 512, 2048, 8192]) {
    const [spec] = selectOwnedWorkloads(`component-inputs-${count}`);
    assert.equal(spec.sfcs, 2);
    const project = generateComponentInputProject(count);
    assert.equal(project.sfcs, 2);
    const app = project.files.get("src/App.vue")!;
    assert.equal(
      [...app.matchAll(/<Child[0-9]+ :value="value" @change="accept" \/>/gu)].length,
      count,
    );
    assert.equal([...app.matchAll(/const Child[0-9]+ = Child/gu)].length, count);
    const [plant] = project.plants;
    assert.equal(plant.file, "src/App.vue");
    assert.equal(app.split("\n")[plant.line - 1], 'const planted0: number = "component-input";');
    assert.match(project.files.get("src/Child.vue")!, /value: number/u);
    assert.match(project.files.get("src/Child.vue")!, /change: \[value: number\]/u);
  }
  for (const count of [0, -1, 1.5, NaN, Infinity])
    assert.throws(() => generateComponentInputProject(count));
});
