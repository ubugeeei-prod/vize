# Commits from before the role folders call the same crate vize_maestro.
select(.reason == "compiler-artifact" and (.target.name == "vize_language_server" or .target.name == "vize_maestro") and .executable != null) | .executable
