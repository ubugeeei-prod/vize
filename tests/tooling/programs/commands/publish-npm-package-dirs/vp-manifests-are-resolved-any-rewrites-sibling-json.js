const fs = require("node:fs");
if (process.cwd().endsWith("b")) {
  fs.writeFileSync("package.json", "{");
  fs.writeFileSync(
    process.env.NPM_FAKE_STATE_PATH,
    JSON.stringify({
      published: { "@vizejs/b": process.env.NPM_FAKE_VERSION },
    }),
  );
}
process.exit(0);
