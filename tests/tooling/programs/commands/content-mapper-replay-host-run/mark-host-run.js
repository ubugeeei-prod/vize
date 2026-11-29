// Record that the host child ran, then report host statistics.
import { writeFileSync } from "node:fs";

const [marker, statistics] = process.argv.slice(2);
writeFileSync(marker, "ran");
process.stdout.write(statistics);
