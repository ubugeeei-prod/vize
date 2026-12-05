import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {payload, publicCall} from './common.mjs';
import {observe} from './runtime.mjs';

const primaryError = 'Props destructure is explicitly prohibited via config.';
export function cliCommand(ctx, name, args, cwd, status = 0) {
  return ctx.command('cli/' + name, process.execPath, [ctx.cli, ...args], cwd, status);
}
export function cliHelp(ctx) {
  const root = cliCommand(ctx, 'help', ['--help'], ctx.directory).stdout.toString();
  assert.match(root, /\bbuild\b/);
  const version = cliCommand(ctx, 'version', ['--version'], ctx.directory).stdout.toString();
  const escaped = ctx.version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.match(version, new RegExp('\\bvize\\s+' + escaped + '(?:\\s|$)'));
  const help = cliCommand(ctx, 'build-help', ['build', '--help'], ctx.directory).stdout.toString();
  for (const option of ['--format', '--output', '--config', '--ssr', '--profile'])
    assert(help.includes(option), `actual public build --help lacks ${option}`);
  assert(/\bjson\b/.test(help) && /\bstats\b/.test(help));
}
export function readCliOutput(ctx, label, file, inputName, native) {
  const bytes = fs.readFileSync(file);
  ctx.write('cli/files/' + label + '.json', bytes);
  const value = JSON.parse(bytes);
  ctx.raw('cli/objects/' + label, value);
  assert.deepEqual(Object.keys(value).sort(), [
    'filename', 'code', 'css', 'errors', 'warnings', 'script_lang', 'macro_artifacts',
  ].sort());
  assert.equal(value.filename, inputName);
  assert.equal(value.code, native.code);
  assert.equal(value.css, native.css === undefined ? null : native.css);
  assert.deepEqual(value.errors, native.errors);
  assert.deepEqual(value.warnings, native.warnings);
  assert.deepEqual(value.macro_artifacts, native.macroArtifacts);
  assert.equal(value.script_lang, 'js');
  return value;
}
export async function configuredCli(ctx, fixed) {
  const cwd = path.join(ctx.directory, 'cli-configured');
  ctx.write('cli-configured/Layout.vue', fixed.source);
  ctx.write('cli-configured/vite.config.mjs', fs.readFileSync(path.join(payload, 'fixtures/vite.config.mjs.txt')));
  ctx.write('cli-configured/serialized-config.json', JSON.stringify({compiler: {script: {propsDestructure: false}}}));
  for (const [label, config] of [['vite', 'vite.config.mjs'], ['json', 'serialized-config.json']]) {
    cliCommand(ctx, 'configured-' + label, ['build', 'Layout.vue', '--format', 'json', '--output', label + '-out', '--ssr', '--config', config], cwd);
    const value = readCliOutput(ctx, 'configured-' + label, path.join(cwd, label + '-out/Layout.json'), 'Layout.vue', fixed.result);
    assert.equal(value.code, fixed.expected);
    assert.equal(Buffer.byteLength(value.code), 602);
    assert.deepEqual(await observe(ctx, 'cli-configured-' + label, value.code, [{count: 1}, {count: 2}]), ['<p>1</p>', '<p>1</p>']);
  }
}
export async function scopedCli(ctx, fixed) {
  const cwd = path.join(ctx.directory, 'cli-scoped');
  const modes = [['default', undefined], ['true', true], ['false', false], ['error', 'error']];
  const config = {entries: modes.filter(([name]) => name !== 'default').map(([name, mode]) => ({
    files: [name + '/**'], compiler: {script: {propsDestructure: mode}},
  }))};
  const inputs = [];
  for (const [name] of modes) for (const copy of ['a', 'b']) {
    const file = `${name}/${copy}/Widget.vue`;
    ctx.write('cli-scoped/' + file, fixed.source);
    inputs.push(file);
  }
  assert.equal(new Set(inputs.map(file => fs.readFileSync(path.join(cwd, file), 'utf8'))).size, 1);
  ctx.write('cli-scoped/serialized-config.json', JSON.stringify(config, null, 2) + '\n');
  ctx.json('cli/scoped-inputs', {cwd, config, inputs, identicalBody: fixed.source});
  const json = cliCommand(ctx, 'scoped-json', ['build', ...inputs, '--format', 'json', '--output', 'json-out', '--ssr', '--config', 'serialized-config.json'], cwd, 1);
  assert.equal((Buffer.concat([json.stdout, json.stderr]).toString().match(/Props destructure is explicitly prohibited via config\./g) ?? []).length, 2);
  let outputBytes = 0;
  const nativeResults = {};
  for (const [name, mode] of modes) {
    const options = {filename: 'Widget.vue', ssr: true, inlineTemplate: false, isTs: false, isProd: false,
      ...(mode === undefined ? {} : {propsDestructure: mode})};
    const result = publicCall(ctx, 'cli/native-scoped-reference-' + name, () => ctx.native.compileSfc(fixed.source, options));
    nativeResults[name] = result;
    assert.deepEqual(result.errors, name === 'error' ? [primaryError] : []);
    for (const copy of ['a', 'b']) {
      const file = path.join(cwd, 'json-out', name, copy, 'Widget.json');
      if (name === 'error') {
        assert(!fs.existsSync(file), 'rejected sources must not produce success artifacts');
      } else {
        const value = readCliOutput(ctx, `scoped-${name}-${copy}`, file, 'Widget.vue', result);
        outputBytes += Buffer.byteLength(value.code);
        assert.deepEqual(await observe(ctx, `cli-scoped-${name}-${copy}`, value.code, [{count: 1}, {count: 2}]),
          name === 'false' ? ['<p>1</p>', '<p>1</p>'] : ['<p>1</p>', '<p>2</p>']);
      }
    }
  }
  assert.notEqual(nativeResults.false.code, nativeResults.true.code);
  // One public stats invocation sees every identical body under all four scopes.
  // Its public outcome is compared; this makes no claim about internal cache hits.
  const stats = cliCommand(ctx, 'scoped-stats', ['build', ...inputs, '--format', 'stats', '--profile', '--output', 'stats-out', '--ssr', '--config', 'serialized-config.json'], cwd, 1);
  const raw = Buffer.concat([stats.stdout, stats.stderr]).toString();
  assert(raw.includes(`6 of 8 file(s) compiled, 2 failed, ${outputBytes} output byte(s)`));
  assert.equal((raw.match(/Props destructure is explicitly prohibited via config\./g) ?? []).length, 2);
  ctx.json('cli/scoped-summary', {inputFiles: 8, identicalBodies: true, accepted: 6, rejected: 2, outputBytes, oneStatsInvocation: true, internalCacheHitClaim: false});
}
