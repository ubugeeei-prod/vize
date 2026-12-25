const { compile, inlineUses } = require(require("./stand-in-path.json"));
const run = (source, options = {}) => {
  try {
    const used = inlineUses(source, options.url);
    const css = compile(used.css, options.syntax === "indented");
    if (!options.sourceMap) return { css, loadedUrls: used.loadedUrls };
    // Like dart-sass: the map names the entry by URL and carries no source
    // text. Its one segment maps the start of the output to the start of the
    // input.
    const sourceMap = { version: 3, sources: [String(options.url)], names: [], mappings: "AAAA" };
    return { css, loadedUrls: used.loadedUrls, sourceMap };
  } catch (error) {
    throw Object.assign(new Error(error.message), {
      sassMessage: error.message,
      span: { start: { line: error.line - 1, column: error.column - 1 } },
    });
  }
};
exports.info = "dart-sass\t1.80.0";
exports.compileString = run;
exports.compileStringAsync = async (source, options) => run(source, options);
exports.initCompiler = () => ({
  compileString: (source, options) => run(source, options),
  dispose() {},
});
exports.initAsyncCompiler = async () => ({
  compileStringAsync: async (source, options) => run(source, options),
  dispose() {},
});
