#!/usr/bin/env node
import { spawn } from 'node:child_process'
import fs from 'node:fs'
const child = spawn(...(process.env.REAL_TSRS.endsWith("tsrs") ? [process.execPath, [process.env.REAL_TSRS, ...process.argv.slice(2)]] : [process.env.REAL_TSRS, process.argv.slice(2)]), { stdio: ['pipe', 'inherit', 'inherit'] })
const log = process.argv.includes('--api') || process.argv.includes('--async') ? fs.openSync(process.env.REQ_LOG + '.' + process.pid, 'w') : 0
fs.appendFileSync(process.env.REQ_LOG + '.args', process.argv.slice(2).join(' ') + '\n')
process.stdin.on('data', b => { if (log) fs.writeSync(log, b); child.stdin.write(b) })
process.stdin.on('end', () => child.stdin.end())
child.on('exit', c => process.exit(c ?? 1))
