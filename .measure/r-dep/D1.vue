<script setup lang="ts">
import { renamed, again, viaTag, fine } from "./barrel";
import * as all from "./legacy";
import { missing } from "./nowhere";
const plain = renamed + again() + fine;
void [plain, viaTag, viaTag.fresh, all.oldValue, all.oldCall(), missing];
</script>
