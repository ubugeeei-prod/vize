<script setup lang="ts">
enum Flags { A = 1, B = 2 }
function invert(): Flags { return ~Flags.A; }
function combine(): Flags { return Flags.A | Flags.B; }
const arrow = (): Flags => ~Flags.B;
let flags: Flags = ~Flags.A;
flags = Flags.A | Flags.B;
declare const count: number;
function loose(): Flags { return ~count; }
void [invert, combine, arrow, flags, loose];
</script>
