#!/usr/bin/env node
if (process.argv[2] === "--version") process.exit(0);
process.stderr.write("Error: IO error: Workspace package alias overlaps another package link\n");
process.exit(1);
