const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(path.join(path.resolve(process.argv[2]), 'package.json'));
const vue = req('vue');
const server = req('@vue/server-renderer');
const compiler = req('@vue/compiler-ssr');
const native = req('@vizejs/native');
const template = '<div><textarea value="a &amp; <b>"></textarea></div>';
const source = '<template>' + template + '</template>\n';
const expectedHtml = '<div><textarea>a &amp; &lt;b&gt;</textarea></div>';
const beforeHtml = '<div><textarea value="a &amp; <b>"></textarea></div>';
const imports = { vue, '@vue/server-renderer': server, 'vue/server-renderer': server };

function imported(code) {
  return code.replace(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g,
    (_, specifiers, packageName) => 'const {' + specifiers.replace(/\bas\b/g, ':') + '} = imports[' + JSON.stringify(packageName) + '];');
}

async function render(component) {
  const app = vue.createSSRApp(component);
  const warnings = [];
  app.config.warnHandler = message => warnings.push(message);
  return { html: await server.renderToString(app), warnings };
}

(async () => {
  const stock = compiler.compile(template, { mode: 'module' });
  const referenceComponent = new Function('imports', imported(stock.code).replace('export function', 'function') + '\nreturn { ssrRender };')(imports);
  const reference = await render(referenceComponent);
  const raw = native.compileSfc(source, { filename: 'Textarea.vue', ssr: true });
  let actual = null;
  let evaluationError = null;
  try {
    const component = new Function('imports', imported(raw.code).replace('export default', 'return'))(imports);
    actual = await render(component);
  } catch (error) {
    evaluationError = { name: error.name, message: error.message, stack: error.stack };
  }
  const packet = {
    source,
    versions: {
      native: req('@vizejs/native/package.json').version,
      vue: req('vue/package.json').version,
      compilerSsr: req('@vue/compiler-ssr/package.json').version,
      serverRenderer: req('@vue/server-renderer/package.json').version,
    },
    raw,
    stockCode: stock.code,
    reference,
    actual,
    evaluationError,
    oracleMatchesPinnedHtml: reference.html === expectedHtml && reference.warnings.length === 0,
    knownBeforeManifestation: actual?.html === beforeHtml && actual.warnings.length === 0 && evaluationError === null,
    equal: JSON.stringify(actual) === JSON.stringify(reference),
  };
  process.stdout.write(JSON.stringify(packet, null, 2) + '\n');
})().catch(error => {
  process.stderr.write(error.stack + '\n');
  process.exitCode = 1;
});
