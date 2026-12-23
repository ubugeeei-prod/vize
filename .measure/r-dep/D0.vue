<script setup lang="ts">
import { api, oldValue, oldCall, overloaded, Base } from "./legacy";
const { old, fresh, run: execute } = api;
const { old: alias = 2 } = api;
const [first] = [api.old];
let copy = old;
copy = alias + fresh + first;
execute();
function local(old: number) { return old + copy; }
class Derived extends Base {
  constructor(inherited: number) { super(); this.inherited = inherited; }
}
const box = { old, fresh };
void [local(oldValue), oldCall(), overloaded(1), overloaded("a"), Derived, box.old];
</script>
