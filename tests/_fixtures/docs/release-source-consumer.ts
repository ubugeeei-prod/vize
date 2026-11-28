import "../../../tools/support/release/github_release_notes.ts";
import { documentationReleaseNote } from "../../../docs/scripts/generate-contract-metadata.ts";

process.stdout.write(documentationReleaseNote());
