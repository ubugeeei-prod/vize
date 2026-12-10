if (args[0] === "publish") {
  const crateName = args.at(-1);
  const native = path.join(process.cwd(), "davinci", crateName, "Cargo.toml");
  const upstreamFork = {
    vize_oxc_parser: "oxc_parser",
    vize_parcel_sourcemap: "parcel_sourcemap",
    vize_lightningcss: "lightningcss",
    vize_oxc_formatter_core: "oxc_formatter_core",
    vize_oxc_formatter: "oxc_formatter",
  }[crateName];
  const manifestPath = upstreamFork
    ? path.join(process.cwd(), "upstream", "forks", upstreamFork, "Cargo.toml")
    : fs.existsSync(native)
      ? native
      : path.join(process.cwd(), "crates", crateName, "Cargo.toml");
  const manifest = fs.readFileSync(manifestPath, "utf8");
  const devTable =
    /^\[\s*(?:dev-dependencies\s*(?:\.|\])|target\s*\.\s*(?:"(?:\\.|[^"\\])*"|'[^']*'|[A-Za-z0-9_-]+)\s*\.\s*dev-dependencies\s*(?:\.|\]))/m;
  if (devTable.test(manifest)) {
    console.error(`publish manifest for ${crateName} still includes dev-dependencies`);
    process.exit(2);
  }
}
