const assert = require('node:assert/strict');
const fs = require('node:fs');
const { performance } = require('node:perf_hooks');
const binding = require(process.env.VIZE_LISTENER_NATIVE);
const rows = [];
const select = process.env.VIZE_LISTENER_FILTER;
let sink;
for (const count of [1, 32, 128]) {
  for (const kind of ['values', 'callbacks', 'once']) {
    const children = Array.from({ length: count }, (_, i) => kind === 'once'
      ? '<section v-once title={label}><p>{label}</p></section>'
      : kind === 'callbacks'
        ? '<button onClickCapture={() => action()} onClickOnce={(e) => action(e)} onClickCapturePassive={function(e) { action(e) }}>x</button>'
        : `<button onClickCapture={handlers[${i}]} onClickOnce={once[${i}]} onClickCapturePassive={passive[${i}]}>x</button>`).join('');
    const source = `const App = () => <main>${children}</main>;`;
    for (const mode of ['vapor', 'vdom', 'vapor-ssr']) {
      if (select && select !== `${count}:${kind}:${mode}`) continue;
      const options = { filename: 'listener.jsx', jsxMode: mode === 'vdom' ? 'vdom' : 'vapor', ssr: mode === 'vapor-ssr' };
      const emit = () => binding.compileJsx(source, options);
      const output = emit();
      assert.deepEqual(output.errors, []);
      for (let i = 0; i < 20; i++) sink = emit();
      const samplesNs = [];
      const iterations = 100;
      for (let sample = 0; sample < 9; sample++) {
        const started = performance.now();
        for (let i = 0; i < iterations; i++) sink = emit();
        samplesNs.push((performance.now() - started) * 1e6);
      }
      assert.deepEqual(emit(), output);
      rows.push({ count, kind, mode, source, output, iterations, samplesNs, memory: process.memoryUsage() });
    }
  }
}
assert(sink);
fs.writeFileSync(process.env.VIZE_LISTENER_PROFILE, JSON.stringify(rows, null, 2));
