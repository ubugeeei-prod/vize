"""Exact cfg64 capacity-source exclusion before the unchanged original32 guard."""
import hashlib

SOURCE = '3838e7835178b41084763c0ed6df767e47dfea01'
TREE = '98c8189799e1722fcf44bf55cb54abf896673e1a'
PARENT = '672d7ef45ce3ce585748cf3bd45c4ec54112f48b'
BASE = '70d043ca33307ce285157ed39a3f9ddc9bd62e4f'
DOM = 'davinci/vize_l4/src/lang/tsrx/dom.rs'
TARGET_DOM = 'davinci/vize_l4/src/targets/dom.rs'
PREAMBLE = 'davinci/vize_l4/src/targets/dom/artifact/buf/preamble.rs'
RENDER_HELPER = 'davinci/vize_l4/src/targets/dom/render_capacity.rs'
PREAMBLE_HELPER = 'davinci/vize_l4/src/targets/dom/artifact/buf/preamble/capacity.rs'
HEAD_HASHES = {
    DOM: '3eae6f7980c1d5006096539d0fbd680711faadd4dcd4dbb17027aebcea7a5349',
    TARGET_DOM: 'ce8bb90ab423690280d13c0b8fcf8d30a7320570046626205035b2c028bae852',
    PREAMBLE: 'a0c44fb49b2406f8574b2579f69edabc0b2965635987d2266d8346cf1478db7f',
    RENDER_HELPER: 'ee4c4ecb506027401531af7f6651672cfb7023f062ac0c6c9426dd578cd0c5f0',
    PREAMBLE_HELPER: '2273769a32f5de4053a6f66b9b47184fab487ec08a60d21236f17186622a9fa3',
}
DOM_CALL = b'''        #[cfg(target_pointer_width = "64")]
        crate::targets::dom::render_capacity::reserve(&mut render, code, &sections);
'''
TARGET_DECL = b'''#[cfg(target_pointer_width = "64")]
pub(crate) mod render_capacity;
'''
PREAMBLE_DECL = b'''#[cfg(target_pointer_width = "64")]
mod capacity;

'''
PREAMBLE_INIT = b'''        #[cfg(target_pointer_width = "64")]
        let mut preamble = String::with_capacity(
            capacity::preamble(&listed, &self.hoists, options).unwrap_or_default(),
        );
'''
PREAMBLE_32 = b'''        #[cfg(not(target_pointer_width = "64"))]
'''
PROJECTIONS = {
    DOM: ([DOM_CALL], 'cd7387addd3ac0ee71923e7b0851fa89b94a387b0cb68bfe6327ad569e0dbf1d', PARENT),
    TARGET_DOM: ([TARGET_DECL], '03d1ebf1ae3a21820ea3ea95a21ca5d43e4988fc60af25253b2f628991d73301', PARENT),
    PREAMBLE: ([PREAMBLE_DECL, PREAMBLE_INIT, PREAMBLE_32], '143fef40d228b103f4035b6b02c9bd9ce5d20cabb28869ae8aa7f176c9bce740', BASE),
}


def sha(data):
    assert type(data) is bytes, 'source must be complete bytes'
    return hashlib.sha256(data).hexdigest()


def checked_projection(data, raw_hash, removals, selected_hash):
    assert sha(data) == raw_hash, 'changed full capacity source'
    for exact in removals:
        assert exact and data.count(exact) == 1, 'missing/changed/duplicate exact cfg64 source'
        data = data.replace(exact, b'', 1)
    assert sha(data) == selected_hash, 'changed32fallback/body or extra source outside exact cfg64 exclusions'
    return data


def capacity_sources(blobs, source, tree):
    assert (source, tree) == (SOURCE, TREE), 'wrong capacity product binding'
    assert type(blobs) is dict and set(blobs) == set(HEAD_HASHES), 'missing/extra capacity source'
    for path, expected in HEAD_HASHES.items():
        assert sha(blobs[path]) == expected, 'changed full source: ' + path
    selected, evidence = {}, {}
    for path, (removals, selected_hash, reference) in PROJECTIONS.items():
        selected[path] = checked_projection(blobs[path], HEAD_HASHES[path], removals, selected_hash)
        evidence[path] = {'rawSha256': HEAD_HASHES[path], 'selected32Sha256': selected_hash,
            'selectedReference': reference, 'removedExactCfg64Blocks': len(removals)}
    return selected[DOM], {'kind': 'exact3838cfg64-capacity-exclusions-before-original70d-guard',
        'source': source, 'tree': tree, 'fullRawSourceSha256': dict(HEAD_HASHES), 'selected32': evidence,
        'helperGating': 'full helper hashes plus exactly pinned cfg64 parent declarations/call/initializer; no arbitrary cfg stripping',
        'targetModuleReference': '672 full module, retaining inherited mapped-module declaration; not whole70d',
        'qualificationScope': 'source/cfg and functional ownership only; no32cost or64cost transfer'}


def self_test():
    count = 0
    def rejects(operation):
        nonlocal count
        try:
            operation()
        except (AssertionError, KeyError, TypeError):
            count += 1
            return
        raise AssertionError('accepted changed capacity source/cfg/body')
    original = b'original32body\n' + DOM_CALL + b'end\n'
    selected = b'original32body\nend\n'
    assert checked_projection(original, sha(original), [DOM_CALL], sha(selected)) == selected
    rejects(lambda: checked_projection(original, '0' * 64, [DOM_CALL], sha(selected)))
    # Refresh only the synthetic raw hash to exercise actual exact-gating and
    # selected-body guards independently from the mandatory full-source hash.
    changed = [original.replace(b'target_pointer_width = "64"', b'target_pointer_width = "32"'),
        original.replace(b'        #[cfg(target_pointer_width = "64")]\n', b''),
        original.replace(b'&sections', b'&different'), original + DOM_CALL,
        original + b'unconditional_reserve();\n', original.replace(b'original32body', b'changed32body')]
    for data in changed:
        rejects(lambda data=data: checked_projection(data, sha(data), [DOM_CALL], sha(selected)))
    fallback = PREAMBLE_DECL + PREAMBLE_INIT + PREAMBLE_32 + b'let mut preamble = String::default();\n'
    removals = [PREAMBLE_DECL, PREAMBLE_INIT, PREAMBLE_32]
    expected = b'let mut preamble = String::default();\n'
    assert checked_projection(fallback, sha(fallback), removals, sha(expected)) == expected
    for data in [fallback.replace(b'not(target_pointer_width = "64")', b'target_pointer_width = "64"'),
        fallback.replace(b'String::default()', b'String::with_capacity(10)'), fallback.replace(PREAMBLE_DECL, b'')]:
        rejects(lambda data=data: checked_projection(data, sha(data), removals, sha(expected)))
    rejects(lambda: capacity_sources({}, SOURCE, TREE))
    rejects(lambda: capacity_sources({}, '0' * 40, TREE))
    rejects(lambda: capacity_sources({}, SOURCE, '0' * 40))
    rejects(lambda: sha('notbytes'))
    print(f'{count} exact cfg64/full-source/selected32 capacity controls passed; no source compilation')
    return count
