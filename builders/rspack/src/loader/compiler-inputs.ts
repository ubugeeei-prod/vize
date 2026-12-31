import type { LoaderContext } from "@rspack/core";
import { typeProjectInputs } from "@vizejs/native";
import type { CompiledModule, VizeSfcLoaderOptions } from "../types/index.ts";

function exists(loader: LoaderContext<VizeSfcLoaderOptions>, file: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    loader.fs.stat(file, (error) => {
      if (!error) resolve(true);
      else if (error.code === "ENOENT" || error.code === "ENOTDIR") resolve(false);
      else reject(error);
    });
  });
}

/** Each loader execution owns its module's watches, even for shared tsconfigs. */
export async function watchCompilerInputs(
  loader: LoaderContext<VizeSfcLoaderOptions>,
  { dependencies, typeProject }: Pick<CompiledModule, "dependencies" | "typeProject">,
): Promise<void> {
  const files = new Set(dependencies);
  const inputs = typeProject ? typeProjectInputs(typeProject.root, typeProject.revision) : [];
  for (const file of inputs ?? []) files.add(file);

  // A nearer tsconfig that does not exist yet can change resolution on creation.
  const paths = [...files];
  const present = await Promise.all(paths.map((file) => exists(loader, file)));
  for (const [index, file] of paths.entries()) {
    if (present[index]) loader.addDependency(file);
    else loader.addMissingDependency(file);
  }

  // A failed build still needs its known watches to recover on the next edit.
  if (!inputs) {
    throw new Error(`[vize] TypeScript project changed while compiling ${loader.resourcePath}`);
  }
}
