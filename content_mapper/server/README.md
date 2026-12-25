# vize_content_mapper_server

The server side of TypeScript's content mapper protocol: `initialize`, `openProject`, `closeProject` and
`transform` over standard input and output.

`vize_content_mapper_typechecker` writes the projection; this crate keeps the projects a host opened and
orders the replies.
