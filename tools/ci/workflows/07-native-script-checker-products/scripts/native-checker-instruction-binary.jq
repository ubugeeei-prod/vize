select(
  .reason == "compiler-artifact"
  and .target.name == "vize_maestro"
  and .profile.test == true
  and .executable != null
)
| .executable
