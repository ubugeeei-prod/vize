import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {hash, payload} from './common.mjs';
import {cliCommand, readCliOutput} from './cli.mjs';

export function serializedPklSettings(bytes) {
  assert(Buffer.isBuffer(bytes), 'retain the actual evaluator stdout bytes');
  const value = JSON.parse(bytes);
  assert.equal(value?.compiler?.script?.propsDestructure, false);
  return bytes;
}

export function serializedPklBuildControl(extension) {
  assert(extension === 'pkl' || extension === 'json');
  return {
    args: ['build', 'Layout.vue', '--format', 'json', '--output', extension + '-out', '--ssr', '--config', 'serialized-config.' + extension],
    status: extension === 'json' ? 0 : 1,
  };
}

export function assertDirectPklRejected(result) {
  assert.equal(result.status, 1);
  assert.equal(result.signal, null);
  assert.deepEqual(result.stdout, Buffer.alloc(0));
  assert.deepEqual(result.stderr, Buffer.from('\x1b[31mError:\x1b[0m failed to parse serialized-config.pkl: explicit --config must be a JavaScript, TypeScript, or JSON Vite config\n'));
}

export function pklRoute(ctx, fixed) {
  const provider = ctx.require('@pkl-community/pkl');
  const executable = ctx.inside(provider.getExePath());
  const bytes = fs.readFileSync(executable);
  const shim = ctx.inside(path.join(ctx.root, 'node_modules/.bin/pkl'));
  const shimBytes = fs.readFileSync(shim);
  fs.accessSync(shim, fs.constants.X_OK);
  ctx.write('packages/pkl-command-shim.bin', shimBytes);
  if (bytes[0] === 35 && bytes.subarray(0, 2048).toString().includes('java')) {
    const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin/java') : 'java';
    const observed = ctx.command('pkl/java-version', java, ['-version']);
    const text = Buffer.concat([observed.stdout, observed.stderr]).toString();
    const major = text.match(/(?:java|openjdk) version "(\d+)/)?.[1];
    assert(major && Number(major) >= 21, 'the installed Pkl wrapper requires Java 21 or newer');
  }
  const version = ctx.command('pkl/version', executable, ['--version']).stdout.toString();
  assert(version.includes('0.30.2'));
  const shimVersion = ctx.command('pkl/project-shim-version', shim, ['--version']).stdout.toString();
  assert(shimVersion.includes('0.30.2'));
  const help = ctx.command('pkl/eval-help', executable, ['eval', '--help']).stdout.toString();
  assert(help.includes('--format'), 'check actual evaluator argv before using it');
  const cwd = path.join(ctx.directory, 'pkl');
  ctx.write('pkl/Layout.vue', fixed.source);
  const schemaURI = pathToFileURL(ctx.schema).href;
  const template = fs.readFileSync(path.join(payload, 'serialized-config.pkl.in'), 'utf8');
  const source = template.replace('@@INSTALLED_SCHEMA_URI@@', schemaURI);
  assert(source.includes(`amends "${schemaURI}"`));
  const file = ctx.write('pkl/serialized-config.pkl', source);
  const evaluated = ctx.command('pkl/eval', executable, ['eval', '--format', 'json', file], cwd);
  ctx.write('pkl/serialized-config.json', serializedPklSettings(evaluated.stdout));
  ctx.json('pkl/provider-schema-receipt', {
    provider: '@pkl-community/pkl@0.30.2', executable, executableSHA256: hash(bytes),
    projectCommandShim: shim, projectCommandShimSHA256: hash(shimBytes),
    schemaPackage: 'vize', schemaPackageVersion: ctx.version, schema: ctx.schema, schemaURI,
    schemaSHA256: hash(fs.readFileSync(ctx.schema)), inputSHA256: hash(source),
    evaluatedJSONSHA256: hash(evaluated.stdout), JAVA_HOME: process.env.JAVA_HOME,
    dedicatedVizeConfigSupported: false,
  });
  for (const extension of ['pkl', 'json']) {
    const control = serializedPklBuildControl(extension);
    const result = cliCommand(ctx, 'serialized-' + extension, control.args, cwd, control.status);
    if (extension === 'pkl') {
      // Public checked --config admits JS/TS/JSON. PKL evaluation above remains
      // positive; its verbatim serialized JSON is the supported build transport.
      assertDirectPklRejected(result);
      continue;
    }
    const output = readCliOutput(ctx, 'serialized-' + extension, path.join(cwd, extension + '-out/Layout.json'), 'Layout.vue', fixed.result);
    assert.equal(output.code, fixed.expected);
  }
  // This existing unsupported filename is a negative boundary, never a fallback.
  ctx.write('pkl/vize.config.pkl', source);
  const unsupported = cliCommand(ctx, 'unsupported-vize-config-pkl', ['build', 'Layout.vue', '--format', 'json', '--output', 'unsupported-out', '--ssr', '--config', 'vize.config.pkl'], cwd, 1);
  assert(Buffer.concat([unsupported.stdout, unsupported.stderr]).toString().includes('vite.config'));
}
