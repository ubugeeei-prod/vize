

The active `module.props-wrapper-14447.expected.txt` is the complete source-built
CLI successor captured by Check run 47465355054 at PR head
`ff4588e217555415f044b8a1fb7876434b514f09` (Actions merge
`a9e9cb156f126f89e17d06bdb3b7e8390d1e3628`). The original input and CLI options
are unchanged. The preserved `module.expected.txt` remains the original
`e06b6b5ddaf20f00fb9e88cbebc3c170ace5d603dbf2cd1b0927b98d920126be` module.
The successor adds the previously missing runtime props declaration for
`defineProps<T>() as any`; the complete module hash is
`fae47178e8e3d040d302d50c18d284a179267396fe75b3778d9055e54f2c0fd6`.
Pinned Vue 3.5.35 source output and actual Vue SSR controls confirm that the
prop must be declared so its value reaches setup/template reads. These remain
compiler regression bytes, with no whole-product native acceptance credit.
