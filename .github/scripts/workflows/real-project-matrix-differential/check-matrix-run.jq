.path == ".github/workflows/real-project-matrix.yml"
and .head_branch == "main"
and .status == "completed"
and (.display_title | contains("scoped-diagnostic") | not)
# A fork pull request can run its own copy of that workflow from a branch named main.
and (.event == "schedule" or .event == "workflow_dispatch")
and .repository.id != null
and .head_repository.id == .repository.id
