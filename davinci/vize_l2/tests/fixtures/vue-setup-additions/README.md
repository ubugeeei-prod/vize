# Additive Vue setup corpus witnesses

The active registry starts empty. A feature that adds Vue setup corpus entries
adds its own JSON file here, together with the source change. It registers only
the additional observations, retaining the original fixed corpus totals and
every native/Croquis comparison. Separate feature files compose without editing
one global counter or admitting future absent sources.

```json
{
  "schemaVersion": 1,
  "files": [
    {
      "path": "path/to/Component.vue",
      "sha256": "SHA256_OF_THE_EXACT_WHOLE_SFC",
      "differences": [
        {
          "name": "ImportedComponent",
          "native": "Some(SetupConst)",
          "oracle": "Some(SetupMaybeRef)"
        }
      ],
      "reactiveSources": [
        { "name": "value", "native": "Some(Ref)", "oracle": "Some(Ref)" }
      ]
    }
  ]
}
```

Kinds come from the actual setup observer and Croquis. A registered source must
be in the ordinary corpus and reach that observer. Missing, duplicate, unknown
or changed fields, source bytes, binding names and kinds fail qualification.
An unregistered observation stays in its old baseline bucket and changes that
bucket's exact count. A registry does not authorize a semantic disagreement:
the original known-difference predicate and all original comparisons still run.
