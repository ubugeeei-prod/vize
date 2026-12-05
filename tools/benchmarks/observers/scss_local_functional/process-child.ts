// Benign Linux tracer protocol controls only; never loads Vize or Sass.
import { spawn } from "node:child_process";
const mode = process.argv[2];
if (mode === "complete") console.log(JSON.stringify({ pid: process.pid }));
else if (mode === "writer") setInterval(() => {}, 1_000);
else {
  const child = spawn(process.execPath, [process.argv[1]!, "writer"], { stdio: "inherit" });
  console.log(JSON.stringify({ pid: process.pid, child: child.pid }));
  if (mode === "orphan") process.exit(0);
  else if (mode === "timeout") setInterval(() => {}, 1_000);
  else throw new Error("unknown synthetic control");
}
