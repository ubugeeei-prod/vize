import assert from "node:assert/strict"; import { spawn } from "node:child_process"; import { mkdirSync, writeFileSync } from "node:fs"; import path from "node:path";
const W = process.env.GITHUB_WORKSPACE!; const root = W + "/tools/support/compat/v1/"; const out = "/tmp/play"; mkdirSync(out + "/shots", { recursive: true });
const { SHIPPED_EDITORS } = await import(root + "editor-five-case/product.ts"); const { windowRows } = await import(root + "editor-five-case/worker.ts");
const { productExamples, expectedLspRows } = await import(root + "lsp-five-case-receipts.ts"); const { workspace } = await import(root + "lsp-five-case-worker.ts"); const { playInZed } = await import(root + "editor-five-case/zed.ts");
const clean = (v: unknown) => JSON.parse(JSON.stringify(v)); const lf = (t: string) => t.replaceAll("\r\n", "\n"); let n = 0, bad = 0; let g = "";
const shot = setInterval(() => spawn("import", ["-window", "root", "-resize", "50%", `${out}/shots/${Date.now()}-${g}.jpg`], { stdio: "ignore" }), 8000);
for (const [group, ex] of Map.groupBy(productExamples(SHIPPED_EDITORS), (e: any) => `${e.vue}-${e.case}`) as Map<string, any[]>) {
  g = group; const p = workspace(path.join(out, "w-" + g), ex[0].vue, W + "/tests/fixtures/qualification/v1-check-five-case");
  const files = ex.map((e: any) => { const file = path.join(p.app, "src", e.filename); writeFileSync(file, e.steps[0].text); return { file, steps: e.steps }; });
  const w = await playInZed(W + "/target/ci/vize-lsp", p.app, files); writeFileSync(`${out}/${g}.json`, JSON.stringify(w, null, 2));
  console.log(g, "status", w.status, w.signal, "servers", JSON.stringify(w.serverExits), "zed", w.report?.editor, "played", w.report?.files.length, "failure", w.report?.failure?.slice(0, 1200));
  const played = w.report?.files.length ?? 0; if (!played) { bad++; continue; }
  const want = expectedLspRows(SHIPPED_EDITORS).filter((r: any) => r.host === "helix" && `${r.vue}-${r.case}` === g);
  for (let i = 0; i < played; i++) {
    n++; const one = [{ ...ex[i], steps: ex[i].steps.map((s: any) => ({ ...s, text: lf(s.text) })) }];
    try { const [row] = windowRows("helix", { name: "Zed", version: w.report!.editor, observes: "received by the editor" } as any, one, { ...w, report: { ...w.report!, failure: null, files: [w.report!.files[i]!] } }); assert.deepEqual(clean(row), clean(want[i])); console.log("  ok", ex[i].filename); }
    catch (e) { bad++; console.log("  DIFFERENT", ex[i].filename, (e as Error).message.slice(0, 900)); }
  }
}
clearInterval(shot); console.log("rows", n, "different", bad); process.exit(bad || n !== 60 ? 1 : 0);
