import { lane, save, finish } from './evidence.mjs';
try {
  await import(`./${lane}.mjs`);
  finish();
} catch (error) {
  save('batch-error.json', { message: error.message, stack: error.stack });
  console.error(error);
  process.exitCode = 1;
}
