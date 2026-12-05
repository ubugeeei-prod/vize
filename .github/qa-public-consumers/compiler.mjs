import path from 'node:path';
import { createRequire } from 'node:module';
const root = process.argv[2];
const require = createRequire(path.join(root, 'package.json'));
const { compileSfc } = require('@vizejs/native');
const source = "<script setup>\nconst a = defineProps(['first'])\nconst b = defineProps(['second'])\n</script>\n<template>{{ a.first }}{{ b.second }}</template>";
const results = [{}, { ssr: true }, { vapor: true }, { isProd: true }].map(options => ({ options, result: compileSfc(source, options) }));
console.log(JSON.stringify({ source, results }, null, 2));
