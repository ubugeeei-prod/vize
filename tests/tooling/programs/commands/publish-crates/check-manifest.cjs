if (args[0] === "publish") {
  const crateName = args.at(-1);
  const manifestPath = require("node:child_process")
    .execFileSync("git", ["ls-files", "*Cargo.toml"], { encoding: "utf8" })
    .split("\n")
    .find(
      (file) =>
        file !== "" && fs.readFileSync(file, "utf8").split("\n").includes(`name = "${crateName}"`),
    );
  const manifest = fs.readFileSync(manifestPath, "utf8");
  const devTable =
    /^\[\s*(?:dev-dependencies\s*(?:\.|\])|target\s*\.\s*(?:"(?:\\.|[^"\\])*"|'[^']*'|[A-Za-z0-9_-]+)\s*\.\s*dev-dependencies\s*(?:\.|\]))/m;
  if (devTable.test(manifest)) {
    console.error(`publish manifest for ${crateName} still includes dev-dependencies`);
    process.exit(2);
  }
}
