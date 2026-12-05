import { lane, save, finish, verifySource } from './evidence.mjs';
try {
  verifySource();
  await import(`./${lane}.mjs`);
  finish();
} catch (error) {
  save('batch-error.json', { message: error.message, stack: error.stack });
  console.error(error);
  process.exitCode = 1;
}
