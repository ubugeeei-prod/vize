import { writeFileSync } from "node:fs";
const partial = process.env.VIZE_LITERAL_PROCESS_PARTIAL_CAPTURE;
if (partial !== undefined) writeFileSync(partial, Buffer.from([0xff, 0x00]));
process.stdout.write(Buffer.from([0xff]));
process.stderr.write(Buffer.from([0xfe]));
if (process.env.VIZE_LITERAL_PROCESS_TIMEOUT === "1") {
  setInterval(() => {}, 1000);
} else {
  process.exit(23);
}
