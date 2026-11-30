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
        "c31f4be018fb6836b574bfa9ce4a72fa3a05442d35ce42b88a42be7512359f3e",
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
        "0089f41daa9aff7e1b15021753499a499e5afca9c4d52d49bb6bd733d3820501",
        14075,
        predecessor,
        successor,
    );
    successor
}
