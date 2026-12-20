This fixture covers script-only Vapor components with an exported jsx arrow.
The source uses the Vapor compiler option. The generated component marker
and default export must survive the Vite JSX pass. The independent compiler
uses Vue 3.6.0-rc.19 and vue-jsx-vapor 3.2.26 with source maps.

The released native image and Vite consumer revision in manifest.json were
observed twice in independent processes. Both produced the same 30 records.
Each capture includes the SFC and JSX calls, compiled module, assembly,
final maps, mount, click and unmount results. A mismatched closing tag and
a broken expression fail in the JSX pass. Repair restores the original input.
Only a fresh source build in Actions can supply candidate receipts.
