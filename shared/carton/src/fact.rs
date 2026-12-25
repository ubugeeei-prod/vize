//! Carton's historical fact paths, retained for one published minor release.
//!
//! Canonical analysis APIs live in [`crate::analysis`]. Re-exports retain trait,
//! enum and unit-constructor identity; concrete aliases retain method and field
//! usage. See the level-vocabulary compatibility decision for the removal window.

#![expect(
    deprecated,
    reason = "the compatibility module re-exports its deprecated historical names"
)]

pub use vize_shared_lib::analysis::{
    ALPHA_GROUPS, AlphaDesc, AlphaDocError, AlphaDocument, AlphaExport, Demand, GroupDesc,
    PRESERVE_BINDINGS, PRESERVE_STRUCTURE, ProducerEntry, StrataError, check_alpha_schema_doc,
    check_strata, produced_count, undeclared_accesses,
};
pub use vize_shared_lib::analysis::{alpha, demand, ids};

/// Use [`vize_shared_lib::analysis::Analysis`].
#[deprecated(note = "use vize_carton::analysis::Analysis")]
pub use vize_shared_lib::analysis::Analysis as FactGroup;
/// Use [`vize_shared_lib::analysis::AnalysisConsumer`].
#[deprecated(note = "use vize_carton::analysis::AnalysisConsumer")]
pub use vize_shared_lib::analysis::AnalysisConsumer as FactConsumer;
/// Use [`vize_shared_lib::analysis::AnalysisProducer`].
#[deprecated(note = "use vize_carton::analysis::AnalysisProducer")]
pub use vize_shared_lib::analysis::AnalysisProducer as FactProducer;

pub use expression::{ExpressionFact, ExpressionFacts, ExpressionFactsAlpha};
pub use manager::FactManager;
pub use preserve::{FactVerify, FactVerifyObserver, NoFactVerify};
pub use registry::FactRegistry;
pub use table::{FactTable, FactTableBuilder};
pub use view::{FactError, FactView};

/// Historical expression-analysis paths.
#[deprecated(note = "use vize_carton::analysis::expression")]
pub mod expression {
    /// Use [`vize_shared_lib::analysis::ExpressionAnalysis`].
    #[deprecated(note = "use vize_carton::analysis::ExpressionAnalysis")]
    pub use vize_shared_lib::analysis::ExpressionAnalysis as ExpressionFacts;
    /// Use [`vize_shared_lib::analysis::ExpressionInfo`].
    #[deprecated(note = "use vize_carton::analysis::ExpressionInfo")]
    pub type ExpressionFact = vize_shared_lib::analysis::ExpressionInfo;
    /// Use [`vize_shared_lib::analysis::ExpressionAnalysisAlpha`].
    #[deprecated(note = "use vize_carton::analysis::ExpressionAnalysisAlpha")]
    pub type ExpressionFactsAlpha = vize_shared_lib::analysis::ExpressionAnalysisAlpha;
}

/// Historical analysis-manager paths.
#[deprecated(note = "use vize_carton::analysis::manager")]
pub mod manager {
    /// Use [`vize_shared_lib::analysis::AnalysisManager`].
    #[deprecated(note = "use vize_carton::analysis::AnalysisManager")]
    pub type FactManager<'r, A> = vize_shared_lib::analysis::AnalysisManager<'r, A>;
}

/// Historical analysis-preservation paths.
#[deprecated(note = "use vize_carton::analysis::preserve")]
pub mod preserve {
    /// Use [`vize_shared_lib::analysis::AnalysisVerify`].
    #[deprecated(note = "use vize_carton::analysis::AnalysisVerify")]
    pub use vize_shared_lib::analysis::AnalysisVerify as FactVerify;
    /// Use [`vize_shared_lib::analysis::AnalysisVerifyObserver`].
    #[deprecated(note = "use vize_carton::analysis::AnalysisVerifyObserver")]
    pub use vize_shared_lib::analysis::AnalysisVerifyObserver as FactVerifyObserver;
    /// Use [`vize_shared_lib::analysis::NoAnalysisVerify`].
    #[deprecated(note = "use vize_carton::analysis::NoAnalysisVerify")]
    pub use vize_shared_lib::analysis::NoAnalysisVerify as NoFactVerify;
    pub use vize_shared_lib::analysis::preserve::{PRESERVE_BINDINGS, PRESERVE_STRUCTURE};
}

/// Historical analysis-registry paths.
#[deprecated(note = "use vize_carton::analysis::registry")]
pub mod registry {
    pub use vize_shared_lib::analysis::registry::{
        GroupDesc, ProducerEntry, StrataError, check_strata,
    };
    /// Use [`vize_shared_lib::analysis::AnalysisRegistry`].
    #[deprecated(note = "use vize_carton::analysis::AnalysisRegistry")]
    pub type FactRegistry<A> = vize_shared_lib::analysis::AnalysisRegistry<A>;
}

/// Historical analysis-table paths.
#[deprecated(note = "use vize_carton::analysis::table")]
pub mod table {
    /// Use [`vize_shared_lib::analysis::AnalysisTable`].
    #[deprecated(note = "use vize_carton::analysis::AnalysisTable")]
    pub type FactTable<G> = vize_shared_lib::analysis::AnalysisTable<G>;
    /// Use [`vize_shared_lib::analysis::AnalysisTableBuilder`].
    #[deprecated(note = "use vize_carton::analysis::AnalysisTableBuilder")]
    pub type FactTableBuilder<G> = vize_shared_lib::analysis::AnalysisTableBuilder<G>;
}

/// Historical analysis-query paths.
#[deprecated(note = "use vize_carton::analysis::view")]
pub mod view {
    /// Use [`vize_shared_lib::analysis::AnalysisError`].
    #[deprecated(note = "use vize_carton::analysis::AnalysisError")]
    pub use vize_shared_lib::analysis::AnalysisError as FactError;
    pub use vize_shared_lib::analysis::view::{produced_count, undeclared_accesses};
    /// Use [`vize_shared_lib::analysis::AnalysisView`].
    #[deprecated(note = "use vize_carton::analysis::AnalysisView")]
    pub type FactView<'m> = vize_shared_lib::analysis::AnalysisView<'m>;
}
