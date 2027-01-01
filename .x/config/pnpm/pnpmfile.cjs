// html-minifier-terser has no release outside its open advisories. Only the
// docs build calls it, on our own pages. pnpm would otherwise also wire it into
// webpack's optional minimizer peer, where no shipped package invokes it.
module.exports = {
  hooks: {
    readPackage(manifest) {
      if (manifest.name === "minimizer-webpack-plugin") {
        delete manifest.peerDependencies?.["html-minifier-terser"];
        delete manifest.peerDependenciesMeta?.["html-minifier-terser"];
      }
      return manifest;
    },
  },
};
