//! Current component-input helper records after the frozen normal-script-emits layer.
use super::receipt::authenticate_successor_receipt;

pub(super) fn slots(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-options-api-slots/successor-prop-value-helpers-14686/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-options-api-slots/successor-prop-value-helpers-14686/receipt.json"
        ),
        "38f4f43caf5cca883c92562f52d487afe0f1982a65c2e7010c8d07a6ee7e2265",
        14686,
        predecessor,
        successor,
    );
    successor
}

pub(super) fn mixed_vue2(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-mixed-vue2/successor-prop-value-helpers-14686/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-mixed-vue2/successor-prop-value-helpers-14686/receipt.json"
        ),
        "5f0bb36aa7b426514a4b6a44e6fe5eb242390724f5e1ccbf2f87667f171770e4",
        14686,
        predecessor,
        successor,
    );
    successor
}
