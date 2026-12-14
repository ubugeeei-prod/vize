import type { NpmPublication } from "./dependencies.ts";

type PublicationState = "pending" | "running" | "published" | "failed" | "blocked";

/** Release a ready dependent immediately, without waiting for unrelated publishers. */
export async function publishReadyPackages(
  plan: readonly NpmPublication[],
  concurrency: number,
  publish: (item: NpmPublication) => Promise<number>,
  blocked: (item: NpmPublication) => void,
): Promise<PublicationState[]> {
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new Error("Invalid publisher concurrency");
  const states: PublicationState[] = plan.map(() => "pending");
  const running = new Map<number, Promise<{ index: number; status: number }>>();
  while (states.some((state) => state === "pending") || running.size > 0) {
    let changed: boolean;
    do {
      changed = false;
      for (const [index, item] of plan.entries()) {
        if (states[index] !== "pending") continue;
        if (
          item.prerequisites.some(
            (target) => states[target] === "failed" || states[target] === "blocked",
          )
        ) {
          states[index] = "blocked";
          blocked(item);
          changed = true;
        }
      }
    } while (changed);
    for (const [index, item] of plan.entries()) {
      if (running.size >= concurrency) break;
      if (
        states[index] !== "pending" ||
        !item.prerequisites.every((target) => states[target] === "published")
      )
        continue;
      states[index] = "running";
      running.set(
        index,
        Promise.resolve()
          .then(() => publish(item))
          .then(
            (status) => ({ index, status }),
            () => ({ index, status: 1 }),
          ),
      );
    }
    if (running.size === 0) {
      if (states.some((state) => state === "pending"))
        throw new Error("Unresolved publication dependencies");
      break;
    }
    const result = await Promise.race(running.values());
    running.delete(result.index);
    states[result.index] = result.status === 0 ? "published" : "failed";
  }
  return states;
}
