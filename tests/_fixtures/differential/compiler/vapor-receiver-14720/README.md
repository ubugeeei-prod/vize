# Vapor handler receiver (#14720)

`Probe.vue.txt` is the minimal [reporter reproduction](https://github.com/ubugeeei-prod/vize/issues/14720).
In Vue Vapor 3.6.0-rc.19, mounting this SFC and clicking the button does not
warn. Released Vize 0.878.0 gives one post-click warning for `this.$id` in
development and none in production inline output. The 3.6.0-rc.17 runtime
still gives the old warning because it passes only five render arguments.

`vapor_setup_handler_receiver` checks the emitted render code. To also mount
and click the fixed output, give it absolute paths to the matching Vue
3.6.0-rc.19 and rc.17 browser Vapor builds and happy-dom 21.0.4:

```sh
VIZE_RECEIVER_VAPOR_RUNTIME=/path/to/vue-rc19/dist/vue.runtime-with-vapor.esm-browser.js \
VIZE_RECEIVER_VAPOR_OLD_RUNTIME=/path/to/vue-rc17/dist/vue.runtime-with-vapor.esm-browser.js \
VIZE_RECEIVER_VAPOR_DOM=/path/to/happy-dom/lib/index.js \
cargo test -p vize_atelier_sfc --test vapor_setup_handler_receiver -- --nocapture
```

Without those paths the Rust codegen checks still run. This is a Vapor CSR
test, not SSR or native L4 promotion evidence.

The differential manifest records only the always-run Rust codegen test,
which compares the compiled render against `render.expected.txt`. The
optional mounted check is separate evidence and does not qualify the case
for SSR, native L4, or browser parity.
