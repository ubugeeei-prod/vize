# Stored Promise assignments (#14521)

The original v0.850.0 command reports the assignment in `assign.ts` at 8:3, while the same SFC statements are accepted. Assignments store the Promise. The reviewed expected JSON keeps both original files clear. `controls.ts` retains a dropped top-level call and a dropped call inside an assigned function; both remain reportable.

The sources and expected contract are pinned in the linter manifest. Registration is not a native parity claim: the always-run collector regression executes these assignment and nested-call boundaries, and public CLI acceptance follows publication.
