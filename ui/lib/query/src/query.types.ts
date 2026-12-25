import { expectTypeOf } from "vitest";

import { defineQuery } from "./define-query.ts";
import { createQueryClient } from "./create-query-client.ts";
import { useQuery } from "./use-query.ts";
import { useMutation } from "./use-mutation.ts";

const query = defineQuery({ key: ["count"], load: async () => 1 });
const client = createQueryClient();
expectTypeOf(client.fetch(query)).toEqualTypeOf<Promise<number>>();
expectTypeOf(client.state(query).value.data).toEqualTypeOf<number | undefined>();
expectTypeOf(useQuery(client, query).data.value).toEqualTypeOf<number | undefined>();
client.setData(query, (value) => (value ?? 0) + 1);
// @ts-expect-error A query's loader fixes its data type.
client.setData(query, "wrong");
// @ts-expect-error Optimistic writes preserve the query's data type.
client.optimistic(query, () => "wrong");
// @ts-expect-error Query keys cannot include undefined or functions.
defineQuery({ key: [undefined], load: async () => 1 });
const mutation = useMutation(async (_signal, id: string, count: number) => ({ id, count }));
expectTypeOf(mutation.mutate("one", 2)).toEqualTypeOf<Promise<{ id: string; count: number }>>();
// @ts-expect-error Mutation arguments are inferred as a tuple.
void mutation.mutate(2, "one");
