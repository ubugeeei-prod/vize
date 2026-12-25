//! The plugin host and health analyzer read the same original inline Vue template.
use vize_linter::plugin_batch::{
    batch::{BuiltBatch, PluginSpec, build_batch},
    document::PluginDocument,
    error::HostError,
    facts::REGISTRY,
};
use vize_semantic_project::TemplateComplexity;
use vize_shared_lib::analysis::AnalysisManager;

/// A batch and its original document for mapping plugin replies.
pub struct PluginTemplateBatch {
    pub document: PluginDocument,
    pub batch: BuiltBatch,
}

/// Independent outputs for the SDK and Doctor's component complexity report.
pub struct PluginTemplateProducts {
    pub plugin: Result<PluginTemplateBatch, HostError>,
    pub complexity: Option<TemplateComplexity>,
}

/// Run the configured plugin fact demands and Doctor's component analysis for
/// the same source. Only inline HTML templates produce complexity observations.
pub fn analyze(source: &str, filename: &str, spec: &PluginSpec<'_>) -> PluginTemplateProducts {
    let prepared = PluginDocument::with_template_pass(source, filename, |lowered| {
        let facts = vize_ir_l1_to_l2::pass::cfg::run(lowered);
        TemplateComplexity::from_facts(&facts, lowered.artifact.source)
    });
    match prepared {
        Ok((document, complexity)) => {
            let plugin = build_batch(&document, spec, &mut AnalysisManager::new(&REGISTRY))
                .map(|batch| PluginTemplateBatch { batch, document });
            PluginTemplateProducts { plugin, complexity }
        }
        Err(error) => PluginTemplateProducts {
            plugin: Err(error),
            complexity: None,
        },
    }
}

/// Register an analyzed source in the cross-file graph. For Vue documents the
/// returned SDK batch and Doctor's stored component record share the original
/// template lowering. The graph retains its normal effect and dependency data.
#[cfg(feature = "plugin-project-facts")]
pub fn register(
    graph: &mut vize_semantic_project::CrossFileAnalyzer,
    path: &std::path::Path,
    source: &str,
    croquis: vize_semantic::Croquis,
    effects: vize_semantic::EffectGraphSummary,
    spec: &PluginSpec<'_>,
) -> (
    vize_semantic_project::FileId,
    Option<Result<PluginTemplateBatch, HostError>>,
) {
    graph.add_file_with_template_pass(path, source, croquis, effects, |source| {
        let products = analyze(source, &path.to_string_lossy(), spec);
        (products.complexity, products.plugin)
    })
}
