/* eslint-disable */
// @ts-nocheck
// Generated from the NAPI-RS export list by scripts/sync-entrypoint.mjs.
// Native target selection and package version checks live in native-binding.js.
const nativeBinding = require("./native-binding");

const compileSfcNative = nativeBinding.compileSfc;
const beginTypeResolutionBatchNative = nativeBinding.beginTypeResolutionBatch;
let activeTypeResolutionTurn = null;
nativeBinding.compileSfc = function compileSfc(source, options) {
  if (typeof beginTypeResolutionBatchNative !== "function") {
    return compileSfcNative(source, options);
  }
  if (activeTypeResolutionTurn === null) {
    const turn = beginTypeResolutionBatchNative();
    activeTypeResolutionTurn = turn;
    queueMicrotask(() => {
      if (activeTypeResolutionTurn !== turn) return;
      activeTypeResolutionTurn = null;
      turn.close();
    });
  }
  return compileSfcNative(source, options);
};

module.exports = nativeBinding;
module.exports.getVueLanguageProjectMetadata = nativeBinding.getVueLanguageProjectMetadata;
module.exports.generateVueLanguageCode = nativeBinding.generateVueLanguageCode;
module.exports.PluginDocumentHandle = nativeBinding.PluginDocumentHandle;
module.exports.PluginLintSession = nativeBinding.PluginLintSession;
module.exports.PluginLintHarness = nativeBinding.PluginLintHarness;
module.exports.TypeResolutionBatch = nativeBinding.TypeResolutionBatch;
module.exports.applyOutputPlugins = nativeBinding.applyOutputPlugins;
module.exports.applyViteDefineReplacements = nativeBinding.applyViteDefineReplacements;
module.exports.artToCsf = nativeBinding.artToCsf;
module.exports.beginTypeResolutionBatch = nativeBinding.beginTypeResolutionBatch;
module.exports.buildDesignTokenMap = nativeBinding.buildDesignTokenMap;
module.exports.buildInspectorGraph = nativeBinding.buildInspectorGraph;
module.exports.chunkVitePrecompileFiles = nativeBinding.chunkVitePrecompileFiles;
module.exports.classifyVitePluginRequest = nativeBinding.classifyVitePluginRequest;
module.exports.collectSfcTemplateAssetUrls = nativeBinding.collectSfcTemplateAssetUrls;
module.exports.compile = nativeBinding.compile;
module.exports.compileCss = nativeBinding.compileCss;
module.exports.compileJsx = nativeBinding.compileJsx;
module.exports.compileSfc = nativeBinding.compileSfc;
module.exports.compileSfcBatch = nativeBinding.compileSfcBatch;
module.exports.compileSfcBatchForTargets = nativeBinding.compileSfcBatchForTargets;
module.exports.compileSfcBatchWithResults = nativeBinding.compileSfcBatchWithResults;
module.exports.compileTsrx = nativeBinding.compileTsrx;
module.exports.compileVapor = nativeBinding.compileVapor;
module.exports.compileWithOutputPlugins = nativeBinding.compileWithOutputPlugins;
module.exports.compileWithTransformPlugins = nativeBinding.compileWithTransformPlugins;
module.exports.createViteBareImportBases = nativeBinding.createViteBareImportBases;
module.exports.createViteBareImportCandidates = nativeBinding.createViteBareImportCandidates;
module.exports.createViteVirtualId = nativeBinding.createViteVirtualId;
module.exports.detectViteHmrUpdateType = nativeBinding.detectViteHmrUpdateType;
module.exports.diffVitePrecompileFiles = nativeBinding.diffVitePrecompileFiles;
module.exports.EndOfLineNapi = nativeBinding.EndOfLineNapi;
module.exports.extractSfcCustomBlocks = nativeBinding.extractSfcCustomBlocks;
module.exports.extractSfcSrcInfo = nativeBinding.extractSfcSrcInfo;
module.exports.extractSfcStyleBlocks = nativeBinding.extractSfcStyleBlocks;
module.exports.findDependentDesignTokens = nativeBinding.findDependentDesignTokens;
module.exports.flattenDesignTokenCategories = nativeBinding.flattenDesignTokenCategories;
module.exports.formatFile = nativeBinding.formatFile;
module.exports.formatFileSync = nativeBinding.formatFileSync;
module.exports.formatSfc = nativeBinding.formatSfc;
module.exports.fromViteVirtualId = nativeBinding.fromViteVirtualId;
module.exports.generateArtCatalog = nativeBinding.generateArtCatalog;
module.exports.generateArtDoc = nativeBinding.generateArtDoc;
module.exports.generateArtDocsBatch = nativeBinding.generateArtDocsBatch;
module.exports.generateArtPalette = nativeBinding.generateArtPalette;
module.exports.generateDeclaration = nativeBinding.generateDeclaration;
module.exports.generateDesignTokensMarkdown = nativeBinding.generateDesignTokensMarkdown;
module.exports.generateSfcScopeId = nativeBinding.generateSfcScopeId;
module.exports.generateVariants = nativeBinding.generateVariants;
module.exports.generateViteHmrCode = nativeBinding.generateViteHmrCode;
module.exports.getNativeBuildToken = nativeBinding.getNativeBuildToken;
module.exports.getPatinaRules = nativeBinding.getPatinaRules;
module.exports.getTypeCheckCapabilities = nativeBinding.getTypeCheckCapabilities;
module.exports.hasSfcScopedStyle = nativeBinding.hasSfcScopedStyle;
module.exports.hasViteHmrChanges = nativeBinding.hasViteHmrChanges;
module.exports.hasVitePrecompileFileMetadataChanged =
  nativeBinding.hasVitePrecompileFileMetadataChanged;
module.exports.inspectLintPlan = nativeBinding.inspectLintPlan;
module.exports.isBuiltinViteDefine = nativeBinding.isBuiltinViteDefine;
module.exports.isLocaleRegistered = nativeBinding.isLocaleRegistered;
module.exports.isSfcImportableAssetUrl = nativeBinding.isSfcImportableAssetUrl;
module.exports.isViteBareSpecifier = nativeBinding.isViteBareSpecifier;
module.exports.lint = nativeBinding.lint;
module.exports.lintOxlintHtml = nativeBinding.lintOxlintHtml;
module.exports.selectOxlintTsrx = nativeBinding.selectOxlintTsrx;
module.exports.lintPatinaSfc = nativeBinding.lintPatinaSfc;
module.exports.lintWithPlugins = nativeBinding.lintWithPlugins;
module.exports.normalizeViteCssModuleFilename = nativeBinding.normalizeViteCssModuleFilename;
module.exports.normalizeViteDevMiddlewareUrl = nativeBinding.normalizeViteDevMiddlewareUrl;
module.exports.normalizeViteFsIdForBuild = nativeBinding.normalizeViteFsIdForBuild;
module.exports.normalizeVitePrecompileBatchSize = nativeBinding.normalizeVitePrecompileBatchSize;
module.exports.normalizeViteRequireBase = nativeBinding.normalizeViteRequireBase;
module.exports.normalizeViteResolvedVuePath = nativeBinding.normalizeViteResolvedVuePath;
module.exports.normalizeViteVirtualVueModuleId = nativeBinding.normalizeViteVirtualVueModuleId;
module.exports.normalizeVizeConfig = nativeBinding.normalizeVizeConfig;
module.exports.nuxtTemplateDiagnostics = nativeBinding.nuxtTemplateDiagnostics;
module.exports.openPluginDocument = nativeBinding.openPluginDocument;
module.exports.parseArt = nativeBinding.parseArt;
module.exports.parseArtStatusWarnings = nativeBinding.parseArtStatusWarnings;
module.exports.parseCssAst = nativeBinding.parseCssAst;
module.exports.parseDesignTokensFromJson = nativeBinding.parseDesignTokensFromJson;
module.exports.parseDesignTokensFromPath = nativeBinding.parseDesignTokensFromPath;
module.exports.analyzeSfc = nativeBinding.analyzeSfc;
module.exports.parseSfc = nativeBinding.parseSfc;
module.exports.parseTemplate = nativeBinding.parseTemplate;
module.exports.pluginToolsModule = nativeBinding.pluginToolsModule;
module.exports.printCssAst = nativeBinding.printCssAst;
module.exports.registerLocale = nativeBinding.registerLocale;
module.exports.registerPluginPlan = nativeBinding.registerPluginPlan;
module.exports.resolveDesignTokenReferences = nativeBinding.resolveDesignTokenReferences;
module.exports.resolveViteAliasRequest = nativeBinding.resolveViteAliasRequest;
module.exports.resolveViteCssImports = nativeBinding.resolveViteCssImports;
module.exports.resolveViteRelativeImport = nativeBinding.resolveViteRelativeImport;
module.exports.resolveViteVuePath = nativeBinding.resolveViteVuePath;
module.exports.rewriteSfcTemplateAssetReferences = nativeBinding.rewriteSfcTemplateAssetReferences;
module.exports.rewriteViteDynamicTemplateImports = nativeBinding.rewriteViteDynamicTemplateImports;
module.exports.rewriteViteImportMetaGlobBase = nativeBinding.rewriteViteImportMetaGlobBase;
module.exports.rewriteViteStaticAssetUrls = nativeBinding.rewriteViteStaticAssetUrls;
module.exports.runCli = nativeBinding.runCli;
module.exports.supportsCliConfigStdin = nativeBinding.supportsCliConfigStdin;
module.exports.scopeViteCssForPipeline = nativeBinding.scopeViteCssForPipeline;
module.exports.shouldApplyViteDefineInVirtualModule =
  nativeBinding.shouldApplyViteDefineInVirtualModule;
module.exports.splitViteIdQuery = nativeBinding.splitViteIdQuery;
module.exports.stripSfcScopedCssComments = nativeBinding.stripSfcScopedCssComments;
module.exports.toViteBrowserImportPrefix = nativeBinding.toViteBrowserImportPrefix;
module.exports.transformViteCssVarsForPipeline = nativeBinding.transformViteCssVarsForPipeline;
module.exports.typeCheck = nativeBinding.typeCheck;
module.exports.typeCheckBatch = nativeBinding.typeCheckBatch;
module.exports.typeCheckWithVirtualTsVisitors = nativeBinding.typeCheckWithVirtualTsVisitors;
module.exports.typeProjectInputs = nativeBinding.typeProjectInputs;
module.exports.typeProjectOwners = nativeBinding.typeProjectOwners;
module.exports.validateDesignTokenReference = nativeBinding.validateDesignTokenReference;
module.exports.wrapSfcScopedPreprocessorStyle = nativeBinding.wrapSfcScopedPreprocessorStyle;

require("./locale-catalogs").wrapLocaleCalls(nativeBinding);
