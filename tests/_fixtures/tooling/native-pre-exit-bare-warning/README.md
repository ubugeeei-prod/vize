# Immutable before-role terminal observations

These unmodified serialized tuples come from the three failed attempts of
[run 48985186321](https://github.com/ubugeeei-prod/vize/actions/runs/48985186321),
source `13fa41356d075047a229f580014b637d3bbeb57f`, SDK 7.0.2 executable SHA-256
`4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4`.
Each gzip contains the original artifact identity, original source-execution
record and whole seven-argument owner tuple. The tests authenticate the entire
uncompressed bytes before registering the retained original merged points.

| Attempt | Artifact | Archive SHA-256 | Original merged trace SHA-256 | Owner |
| --- | --- | --- | --- | --- |
| 1 | 16620984179 | 63723c98bbc257495bea69c8e7d7995bc1d07c2272074beed7f744a81bae15ed | 5179cbbfb3f3d3a590b3408f5600ee517658cdb4ae68a2edddc8c4f0e520907f | 20134 |
| 2 | 16621508025 | 2378db35909b7569e33c0a21b2b09298f86fd6799b781c72b4623dedfaf8a3e0 | bce1c56eeeedb756557ab61a29199f0c761336a6af9ab36705b4374fd50db759 | 20199 |
| 3 | 16621807521 | 866300c445695df70864c3ca78d9f2412e48c91b6996ed36f4b928398c511e88 | bd6e6cbaf9161b129055d59041f8b83e8f232ddc2487b83f5ee174bf24b56374 | 20226 |

Attempt 1 is stored in the sibling `native-stdout-separator-root-warning`
directory: the complete three-packet stdout root log includes its blank
separator, followed by one completed bare stderr warning. Attempts 2 and 3
retain two stdout log packets, a completed bare warning and the exact
127-byte cancellation write request entered before the exit request. Their
results remain respectively `? <unavailable>` and `?`; neither completion
nor written byte count is inferred.

Reconstruction used the unchanged native trace parser on all seven SDK owners,
restored global merged coordinates from their original per-thread positions,
and deep-compared all seven whole terminal-state records against the original
Actions JSON. The full archive CRC and SHA-256 and the original full merged
trace byte count and SHA-256 were independently checked. No packet, output
byte, API prefix, ownership row or completion record was normalized.

These are finite observations of the immutable baseline. All native,
functional, registration and lifecycle qualification flags remain false. The
two unknown write outcomes also keep stderr/raw-I/O completeness false.
Previous dispatchers and their authority are retained as authenticated frozen
sources; their prior finite contracts remain independently exercised.

The sibling `native-sdk-cancellation-warning` preserves another whole tuple
from [run 48992221636](https://github.com/ubugeeei-prod/vize/actions/runs/48992221636),
artifact 16623409271, archive SHA-256
`49200fb09cdd2c62b73ccb970ebb6b5dbdb56be1ea244479397b921f55675d13`.
Its original 1,050,433,625-byte merged trace has SHA-256
`97516c1608174ce8a59c0c272221c59127a8168b06d101595c7b713d1f0000dc`.
All seven whole owner states were independently reconstructed and compared
against the original Actions JSON after whole archive SHA-256/CRC and trace
length/hash verification. The sealed owner 20134 tuple is 10,752,578 bytes,
SHA-256 `fe8961f6689a46581c4884e17cc3f2cec6c19a8023dce5f06825e197298b75a8`.

This tuple retains the acknowledged root registration, all three stdout root
logs, the unanswered SDK program-file registration and the completed 32-byte
stderr warning. Its exact 127-byte cancellation request entered four
microseconds after the exit request; the result remains `?`, without any
inferred delivered bytes. The original undecoded teardown operation is also
retained. The old audit dispatch is frozen byte-for-byte, and the strict new
observer grants no native, functional, registration or lifecycle credit.
