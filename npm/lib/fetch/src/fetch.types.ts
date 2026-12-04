import { expectTypeOf } from "vitest";

import { createFetch } from "./create-fetch.ts";
import { useFetch } from "./use-fetch.ts";

const request = createFetch();
expectTypeOf(request("https://example.com")).toEqualTypeOf<Promise<Response>>();
expectTypeOf(request("https://example.com", {}, (response) => response.text())).toEqualTypeOf<
  Promise<string>
>();
const state = useFetch(async (_signal, id: number) => String(id));
expectTypeOf(state.execute(1)).toEqualTypeOf<Promise<string>>();
expectTypeOf(state.data.value).toEqualTypeOf<string | undefined>();
// @ts-expect-error The operation's arguments remain typed.
void state.execute("wrong");
// @ts-expect-error Public state is read-only.
state.data.value = "wrong";
