import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const logs = fileURLToPath(new URL("../../target/app-e2e-logs/raw-checker", import.meta.url));

function stand(name: string, body: string): string {
  fs.mkdirSync(logs, { recursive: true });
  const file = path.join(logs, name);
  fs.writeFileSync(file, `#!/bin/bash\nset -o pipefail\n${body}`, { mode: 0o755 });
  return file;
}

/** A stand-in for the checker that keeps a copy of what a CLI run printed. */
export const recordChecker = (binary: string, name: string) =>
  stand(
    `checker-${name}.sh`,
    `case " $* " in *" --lsp "*|*" --api "*|*" --version "*) exec "${binary}" "$@";; esac
log="${logs}/\${RECORD_ID:-none}.raw.$$.txt"
echo "# $PWD $*" > "$log"
"${binary}" "$@" | tee -a "$log"
exit "\${PIPESTATUS[0]}"
`,
  );

/** A stand-in for Vize that keeps a copy of what a check printed. */
export const recordVize = (binary: string) =>
  stand(
    "vize.sh",
    `if [ "$1" != check ]; then exec "${binary}" "$@"; fi
export RECORD_ID="$(date +%s%N)-$$"
echo "$PWD $*" > "${logs}/$RECORD_ID.command.txt"
"${binary}" "$@" | tee "${logs}/$RECORD_ID.shown.json"
exit "\${PIPESTATUS[0]}"
`,
  );
