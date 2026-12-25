// An observer-only layer: original fixture/configuration bytes remain untouched.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

interface NuxtHooks {
  hooks: {
    afterEach(listener: (event: { name: string; args: unknown[] }) => void): void;
  };
}

export default {
  hooks: {
    ready(nuxt: NuxtHooks) {
      const directory = process.env.VIZE_ENVIRONMENT_MANIFEST_DIRECTORY;
      assert.ok(directory, "the manifest observation directory is required");
      let sequence = 0;
      nuxt.hooks.afterEach(({ name, args }) => {
        if (name !== "build:manifest") return;
        fs.mkdirSync(directory, { recursive: true });
        fs.writeFileSync(
          path.join(directory, `${String(sequence++).padStart(4, "0")}.json`),
          JSON.stringify(args[0], null, 2) + "\n",
        );
      });
    },
  },
};
