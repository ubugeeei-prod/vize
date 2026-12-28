//! Pin the generic library slot helper edit before replaying earlier sources.
pub(super) fn record() -> serde_json::Value {
    super::shared_usage_contracts::load(
        "tests/_fixtures/tooling/library-slot-inference-15194.json",
        "1fce3881772b80e78b888e2c5180950ae73796da2aafc3e78d515563d0f4ea79",
        "vize.librarySlotInferenceSource.v1",
    )
}
