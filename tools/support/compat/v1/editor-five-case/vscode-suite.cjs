// Runs inside VS Code's extension host, which loads CommonJS only. It types the
// planned edits into real editors and reports the diagnostics that VS Code shows.
const fs = require("node:fs");
const vscode = require("vscode");

const TIMEOUT_MS = 60_000;
const plan = JSON.parse(fs.readFileSync(process.env.V1_EDITOR_PLAN, "utf8"));

const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
/** Complete lines only: the recorder may be writing the last one. */
const messages = () =>
  read(plan.transcript)
    .split("\n")
    .slice(0, -1)
    .map((line) => JSON.parse(line));

async function waitFor(label, probe, timeout = TIMEOUT_MS) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const found = probe();
    if (found !== undefined && found !== false) return found;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** A diagnostic of VS Code in the terms of the protocol, with every field it has. */
function shown(diagnostic) {
  const { range, severity, code, source, message, tags, relatedInformation } = diagnostic;
  const linked = code !== null && typeof code === "object";
  const point = ({ line, character }) => ({ line, character });
  return {
    range: { start: point(range.start), end: point(range.end) },
    severity: severity + 1,
    code: linked ? code.value : (code ?? undefined),
    codeDescription: linked ? { href: code.target.toString(true) } : undefined,
    source,
    message,
    tags: tags?.length ? tags : undefined,
    relatedInformation: relatedInformation?.length ? relatedInformation.length : undefined,
  };
}

/** VS Code's own TypeScript stays on, as it is for users; it names its own source. */
const vize = (uri) =>
  vscode.languages
    .getDiagnostics(uri)
    .filter(({ source }) => source?.startsWith("vize"))
    .map(shown);

/** The server's own answer to VS Code's hover on the alias import. */
async function hover(document) {
  const from = messages().length;
  const line = document
    .getText()
    .split("\n")
    .findIndex((text) => text.includes("@shared/label"));
  const character = document.lineAt(line).text.indexOf("label") + 1;
  await vscode.commands.executeCommand(
    "vscode.executeHoverProvider",
    document.uri,
    new vscode.Position(line, character),
  );
  return waitFor("the server's hover answer", () => {
    const seen = messages().slice(from);
    const asked = seen.find(
      ({ dir, msg }) => dir === "c2s" && msg?.method === "textDocument/hover",
    );
    const answer = seen.find(
      ({ dir, session, msg }) =>
        dir === "s2c" && session === asked?.session && !msg?.method && msg?.id === asked?.msg.id,
    );
    return answer && { contents: answer.msg.result?.contents?.value ?? null };
  });
}

async function look(document) {
  const uri = document.uri.toString();
  const { version } = document;
  await waitFor(`the result for ${uri} version ${version}`, () =>
    read(plan.log).includes(`sent collected diagnostics for ${uri} version ${version}\n`),
  );
  // The answer to a later request follows every queued publication.
  const { contents } = await hover(document);
  const published = messages().findLast(
    ({ dir, msg }) =>
      dir === "s2c" &&
      msg?.method === "textDocument/publishDiagnostics" &&
      msg.params.uri === uri &&
      msg.params.version === version,
  );
  if (!published) throw new Error(`version ${version} of ${uri} was never published`);
  // Pacing only: what VS Code shows is reported whether or not it catches up.
  await waitFor(
    "VS Code to show the publication",
    () => vize(document.uri).length === published.msg.params.diagnostics.length,
    5_000,
  ).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 250));
  return {
    uri,
    version,
    text: document.getText(),
    language: document.languageId,
    hover: contents,
    diagnostics: vize(document.uri),
  };
}

async function type(document, { range, text }) {
  const edit = new vscode.WorkspaceEdit();
  const { start, end } = range;
  edit.replace(
    document.uri,
    new vscode.Range(start.line, start.character, end.line, end.character),
    text,
  );
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error("VS Code refused the edit");
}

exports.run = async () => {
  const report = { editor: vscode.version, files: [], failure: null };
  try {
    await vscode.extensions.getExtension("ubugeeei.vize").activate();
    for (const { file, edits } of plan.files) {
      const saved = fs.readFileSync(file, "utf8");
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
      await vscode.window.showTextDocument(document, { preview: false });
      const looks = [await look(document)];
      for (const edit of edits) {
        await type(document, edit);
        looks.push(await look(document));
      }
      if (fs.readFileSync(file, "utf8") !== saved) throw new Error(`an edit was saved: ${file}`);
      report.files.push(looks);
      await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
    }
    // The extension's own command stops its server: shutdown, exit, process exit.
    const servers = () =>
      messages().filter(({ event, argv }) => event === "spawn" && !argv.includes("--version"));
    const [server] = servers();
    await vscode.commands.executeCommand("vize.disable");
    await waitFor("the server to exit", () =>
      messages().some(({ event, session }) => event === "exit" && session === server.session),
    );
    if (servers().length !== 1) throw new Error("the extension started more than one server");
  } catch (error) {
    report.failure = error.stack ?? String(error);
  }
  fs.writeFileSync(plan.output, JSON.stringify(report, null, 2), { flag: "wx" });
  if (report.failure) throw new Error(report.failure);
};
