import fs from 'node:fs';
import path from 'node:path';
import {serialize} from 'node:v8';
import {context, verifyPayload} from './common.mjs';
import {configuredFalse, nativeMatrix} from './native.mjs';
import {cliHelp, configuredCli, scopedCli} from './cli.mjs';
import {pklRoute} from './pkl.mjs';

const [root, version, directory] = process.argv.slice(2);
let stage = 'preconditions';
const receipt = {publicExecuted: false, acceptancePassed: false, qualification: false, version};
try {
  verifyPayload();
  const ctx = context(root, version, directory);
  receipt.publicExecuted = true;
  stage = 'native-44';
  await nativeMatrix(ctx);
  stage = 'native-configured-false-602';
  const fixed = configuredFalse(ctx);
  stage = 'actual-cli-help';
  cliHelp(ctx);
  stage = 'cli-configured-false-602';
  await configuredCli(ctx, fixed);
  stage = 'cli-scoped-identical-bodies-json-and-stats';
  await scopedCli(ctx, fixed);
  stage = 'installed-pkl-schema-serialized-route';
  pklRoute(ctx, fixed);
  receipt.acceptancePassed = true;
  receipt.stage = 'passed-public-acceptance';
  receipt.qualificationReason = 'Source Full qualification and release admission are separate external gates.';
} catch (error) {
  receipt.stage = stage;
  receipt.error = {name: error.name, message: error.message, stack: error.stack};
  fs.writeFileSync(path.join(directory, 'failure.v8'), serialize(error));
  process.exitCode = 1;
} finally {
  fs.writeFileSync(path.join(directory, 'acceptance.json'), JSON.stringify(receipt, null, 2) + '\n');
}
