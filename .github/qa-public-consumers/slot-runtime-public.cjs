const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const consumerRoot = path.resolve(process.argv[2]);
const req = createRequire(path.join(consumerRoot, 'package.json'));
const vue = req('vue');
const server = req('@vue/server-renderer');
const compiler = req('@vue/compiler-ssr');
const native = req('@vizejs/native');
const template = '<Child><section><i class="item">slotted</i><b :title="msg">x</b><img src="x" /></section></Child>';
const source = '<template>\n  ' + template + '\n</template>\n';
const imports = { vue, '@vue/server-renderer': server, 'vue/server-renderer': server };

function imported(code) {
  return code.replace(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g,
    (_, specifiers, packageName) => 'const {' + specifiers.replace(/\bas\b/g, ':') + '} = imports[' + JSON.stringify(packageName) + '];');
}

function referenceComponent(template, scopeId) {
  const result = compiler.compile(template, { mode: 'module', scopeId });
  return new Function('imports', imported(result.code).replace('export function', 'function') + '\nreturn { ssrRender };')(imports);
}

async function render(component) {
  const Child = referenceComponent('<section class="child"><slot /></section>', 'data-v-child');
  Child.__scopeId = 'data-v-child';
  component.components = { Child };
  component.data = () => ({ msg: 'title' });
  const app = vue.createSSRApp(component);
  const warnings = [];
  app.config.warnHandler = message => warnings.push(message);
  return { html: await server.renderToString(app), warnings };
}

(async () => {
  const reference = await render(referenceComponent(template));
  const raw = native.compileSfc(source, { filename: 'Layout.vue', ssr: true });
  let actual = null;
  let evaluationError = null;
  try {
    const component = new Function('imports', imported(raw.code).replace('export default', 'return'))(imports);
    actual = await render(component);
  } catch (error) {
    evaluationError = { name: error.name, message: error.message, stack: error.stack };
  }
  const expectedHtml = '<section class="child" data-v-child><!--[--><section data-v-child-s><i class="item" data-v-child-s>slotted</i><b title="title" data-v-child-s>x</b><img src="x" data-v-child-s></section><!--]--></section>';
  const packet = {
    source,
    versions: {
      native: req('@vizejs/native/package.json').version,
      vue: req('vue/package.json').version,
      compilerSsr: req('@vue/compiler-ssr/package.json').version,
      serverRenderer: req('@vue/server-renderer/package.json').version,
    },
    raw,
    reference,
    actual,
    evaluationError,
    oracleMatchesPinnedHtml: reference.html === expectedHtml && reference.warnings.length === 0,
    equal: JSON.stringify(actual) === JSON.stringify(reference),
  };
  process.stdout.write(JSON.stringify(packet, null, 2) + '\n');
})().catch(error => {
  process.stderr.write(error.stack + '\n');
  process.exitCode = 1;
});
