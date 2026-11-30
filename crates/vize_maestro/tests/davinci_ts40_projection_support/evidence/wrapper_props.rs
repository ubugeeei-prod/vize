//! Intersected wrapper props, layered after the required TSX keys.
use super::receipt::authenticate_successor_receipt;

pub(super) fn slots(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-options-api-slots/successor-wrapper-props/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-options-api-slots/successor-wrapper-props/receipt.json"
        ),
        "2345867b18cdc1749a2c025d3661a6e72fe5d94d9455ecb62a75be622cd123f3",
        14168,
        predecessor,
        successor,
    );
    successor
}

pub(super) fn mixed_vue2(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-mixed-vue2/successor-wrapper-props/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!("../fixtures/public-instance-mixed-vue2/successor-wrapper-props/receipt.json"),
        "d3ad21cf47f573ba01f42e10d6edac6fcd7bb6656afdd992c9457018d67d6ec2",
        14168,
        predecessor,
        successor,
    );
    successor
}
