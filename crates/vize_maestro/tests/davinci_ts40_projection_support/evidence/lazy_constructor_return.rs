//! The lazy return composes after every frozen readonly-prop predecessor.
use super::receipt::authenticate_successor_receipt;

pub(super) fn slots(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-options-api-slots/successor-lazy-return-14325/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-options-api-slots/successor-lazy-return-14325/receipt.json"
        ),
        "f1e921e0ab576dc61d969dcdfb5b86fbf5aa9b6787ba73ec7330469472a50695",
        14330,
        predecessor,
        successor,
    );
    successor
}

pub(super) fn mixed_vue2(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-mixed-vue2/successor-lazy-return-14325/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-mixed-vue2/successor-lazy-return-14325/receipt.json"
        ),
        "69ed7d828994c7681c3dce7d851ab44ff039baf8afeca5c9533b89286813e349",
        14330,
        predecessor,
        successor,
    );
    successor
}
