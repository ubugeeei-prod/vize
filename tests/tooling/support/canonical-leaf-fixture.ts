import fs from "node:fs";
import { constants } from "node:os";
import { join, posix } from "node:path";
import { gitObjectId } from "../../../tools/support/compat/github/canonical-corpus-inventory.mjs";
import { cycleOwner } from "../../../tools/support/compat/github/canonical-corpus-logical-walk.ts";
import type {
  CorpusChildren,
  CorpusNodes,
} from "../../../tools/support/compat/github/canonical-corpus-types.ts";

export function fixture(root: string) {
  const nodes: CorpusNodes = new Map([["", { path: "", mode: "40000" }]]);
  const children: CorpusChildren = new Map([["", new Set()]]);
  const add = (path: string, mode: string, bytes = Buffer.alloc(0)) => {
    const owner = posix.dirname(path) === "." ? "" : posix.dirname(path);
    if (!nodes.has(owner)) add(owner, "40000");
    const node = {
      path,
      mode,
      repository: cycleOwner.repository,
      revision: cycleOwner.revision,
      ...(mode === "40000" ? {} : { id: gitObjectId("blob", bytes) }),
      ...(mode === "120000" ? { target: bytes.toString("utf8") } : {}),
    };
    nodes.set(path, node);
    children.get(owner)!.add(posix.basename(path));
    if (mode === "40000") {
      children.set(path, new Set());
      fs.mkdirSync(join(root, path));
    } else if (mode === "120000") fs.symlinkSync(bytes.toString("utf8"), join(root, path));
    else fs.writeFileSync(join(root, path), bytes);
  };
  add("jellyfin-vue/src/Z.vue", "100644", Buffer.from("<template>authored\r\n雪😀</template>\r\n"));
  add(
    "jellyfin-vue/src/.vue",
    "100644",
    Buffer.from("not a Rust extension match\0whole leaf bytes\r\n"),
  );
  add("jellyfin-vue/z-metadata", "100644", Buffer.from("independent committed non-Vue leaf\n"));
  add(cycleOwner.path, "120000", Buffer.from(cycleOwner.target));
  add("jellyfin-vue/copy", "120000", Buffer.from("src"));
  return { nodes, children, add };
}

export function metadataFailure(path: string) {
  return Object.assign(new Error(`authored ELOOP control: ${path}`), {
    code: "ELOOP",
    errno: -constants.errno.ELOOP,
    syscall: "stat",
    path,
  });
}
