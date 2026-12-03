//! Readonly declared public props, after every frozen predecessor.
use super::receipt::authenticate_successor_receipt;

pub(super) fn slots(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-options-api-slots/successor-public-props-14332/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-options-api-slots/successor-public-props-14332/receipt.json"
        ),
        "c501a7a71f45ab742cbf306294b0c4ae24266f79378d7fccb756f14f497be524",
        14332,
        predecessor,
        successor,
    );
    successor
}

pub(super) fn mixed_vue2(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-mixed-vue2/successor-public-props-14332/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-mixed-vue2/successor-public-props-14332/receipt.json"
        ),
        "58f733f43f86d096c5712ba5ecbecc0a4de0b3e3614c17a2f873607052e53503",
        14332,
        predecessor,
        successor,
    );
    successor
}
