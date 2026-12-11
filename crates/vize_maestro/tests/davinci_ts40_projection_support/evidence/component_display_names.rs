//! The component's instance and checked component type named after its file.
use super::receipt::authenticate_successor_receipt;

pub(super) fn slots(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-options-api-slots/successor-component-display-names/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-options-api-slots/successor-component-display-names/receipt.json"
        ),
        "3cdf686c7d0379f6a002f8706ee9c3acabb896e954580209a848378a4774cb57",
        14700,
        predecessor,
        successor,
    );
    successor
}

pub(super) fn mixed_vue2(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-mixed-vue2/successor-component-display-names/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-mixed-vue2/successor-component-display-names/receipt.json"
        ),
        "8facf884ddbd60f2a3598b206a6629b4037eb5dca9af8caddaeb867ddb9dcef0",
        14700,
        predecessor,
        successor,
    );
    successor
}
