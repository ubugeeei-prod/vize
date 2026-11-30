//! Advance complete projection packets after the shared DOM declaration.
use super::receipt::authenticate_successor_receipt;

pub(super) fn slots(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-options-api-slots/successor-shared-dom-types/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-options-api-slots/successor-shared-dom-types/receipt.json"
        ),
        "3e758e825ee374617ec5be2e0699f24894b3e5a5c1c77afc60d590d98e94a172",
        14075,
        predecessor,
        successor,
    );
    successor
}

pub(super) fn mixed_vue2(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-mixed-vue2/successor-shared-dom-types/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-mixed-vue2/successor-shared-dom-types/receipt.json"
        ),
        "78ae14516c786cf80e545ec82870ff409bff50e3af52a3f42c4af6a2ea7f520a",
        14075,
        predecessor,
        successor,
    );
    successor
}
