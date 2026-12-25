import { npmTagForVersion, releaseChannel } from "../../../support/release/npm-tag.ts";

const [version, option] = process.argv.slice(2);
if (version === undefined || (option !== undefined && option !== "--channel")) {
  console.log("Usage: node .x/commands/release/npm/tag.ts <version> [--channel]");
  process.exitCode = 1;
} else {
  console.log(option === "--channel" ? releaseChannel(version) : npmTagForVersion(version));
}
