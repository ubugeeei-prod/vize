// Runs inside VS Code's extension host, which loads CommonJS only. It opens each
// art file as an author does, makes the asked edits, and reports what VS Code shows.
const fs = require("node:fs");
const vscode = require("vscode");

/** VS Code's own tokens of the saved file: `[text, scopes]`. */
async function look(document) {
  const tokens = await vscode.commands.executeCommand(
    "_workbench.captureSyntaxTokens",
    document.uri,
  );
  return {
    text: document.getText(),
    language: document.languageId,
    diagnostics: vscode.languages.getDiagnostics(document.uri).map(({ message }) => message),
    tokens: tokens.map(({ c, t }) => [c, t]),
  };
}

async function save(document, { start, before, after }) {
  const range = new vscode.Range(
    document.positionAt(start),
    document.positionAt(start + before.length),
  );
  if (document.getText(range) !== before) throw new Error(`not at ${start}: ${before}`);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, range, after);
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error("VS Code refused the edit");
  if (!(await document.save())) throw new Error("VS Code did not save the file");
}

exports.run = async () => {
  const { extension, files, output } = JSON.parse(
    fs.readFileSync(process.env.V1_MUSEA_EDITOR_PLAN, "utf8"),
  );
  const looks = [];
  for (const { file, edits } of files) {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
    await vscode.window.showTextDocument(document);
    const seen = [await look(document)];
    for (const edit of edits) {
      await save(document, edit);
      seen.push(await look(document));
    }
    looks.push(seen);
  }
  // Opening an art file is what activates it; a failure rejects with its reason.
  const art = vscode.extensions.getExtension(extension);
  await art.activate();
  const report = { vscode: vscode.version, active: art.isActive, looks };
  fs.writeFileSync(output, JSON.stringify(report), { flag: "wx" });
};
