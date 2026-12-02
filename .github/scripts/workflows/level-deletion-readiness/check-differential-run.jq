.head_sha == $sha
and .conclusion == "success"
and .path == ".github/workflows/real-project-matrix-differential.yml"
and (.event == "workflow_run" or .event == "workflow_dispatch")
