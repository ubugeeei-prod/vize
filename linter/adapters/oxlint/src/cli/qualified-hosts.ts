/**
 * Oxlint hosts whose installed packages pass the complete standalone HTML and
 * original-path TSRX packet suites in regular CI. The native profile admits
 * exactly these versions; widen both only together with that CI evidence.
 */
export const qualifiedOxlintHosts: readonly string[] = ["1.78.0", "1.81.0", "1.86.0", "1.96.0"];
