import { expect, it, vi } from "vitest";

import { createMemoryHistory } from "./create-memory-history.ts";

it("preserves each traversal's URL when another subscriber changes history synchronously", () => {
  const history = createMemoryHistory();
  history.push("/one");
  history.push("/two");
  history.listen(() => history.push("/replacement"));
  const next = vi.fn();
  history.listen(next);
  history.go(-1);
  expect(history.current()).toBe("/replacement");
  expect(next).toHaveBeenCalledExactlyOnceWith({ href: "/one", delta: -1 });
  history.dispose();
});

it("does not notify a newly added or already released subscriber during the same traversal", () => {
  const history = createMemoryHistory();
  history.push("/one");
  const added = vi.fn();
  const removed = vi.fn();
  let stop = () => {};
  history.listen(() => {
    stop();
    history.listen(added);
  });
  stop = history.listen(removed);
  history.go(-1);
  expect(added).not.toHaveBeenCalled();
  expect(removed).not.toHaveBeenCalled();
  history.go(1);
  expect(added).toHaveBeenCalledExactlyOnceWith({ href: "/one", delta: 1 });
  history.dispose();
});

it("treats out-of-range traversal as a no-op and owns disposal of its listeners", () => {
  const history = createMemoryHistory();
  const listener = vi.fn();
  history.listen(listener);
  history.go(1);
  history.go(-1);
  history.go(0);
  expect(listener).not.toHaveBeenCalled();
  expect(history.current()).toBe("/");
  expect(() => history.go(1.5)).toThrow("safe integer");
  history.dispose();
  history.dispose();
  expect(() => history.push("/new")).toThrow("disposed");
});
