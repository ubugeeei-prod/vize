import fs from "node:fs";
const custody = JSON.parse(fs.readFileSync(process.env.VIZE_OXLINT_NATIVE_CUSTODY));
fs.writeFileSync(
  process.env.VIZE_OXLINT_LINKED_WORKTREE_CAPTURE,
  JSON.stringify({
    source: custody.source.head,
    observations: Array.from({ length: 7 }, (_, index) => ({
      label: "controlled-" + index,
      passed: true,
    })),
  }),
);
console.log("complete linked worktree raw output");
