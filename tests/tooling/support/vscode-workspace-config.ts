import fs from "node:fs";
import path from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { runVmProgram } from "./vm-programs.ts";
import { EventEmitter } from "node:events";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const source = fs.readFileSync(
  path.join(root, "language_tools/editors/vscode/src/workspace-config.ts"),
  "utf8",
);

export const CONFIG_GLOB = "original-project-config-glob";

export interface FileUri {
  scheme: string;
  path: string;
  fsPath: string;
  toString: () => string;
}
interface WorkspaceFolder {
  uri: FileUri;
  name: string;
  index: number;
}
interface Disposable {
  dispose: () => void;
}
type UriCallback = (uri: FileUri) => void;
interface FolderChange {
  added: WorkspaceFolder[];
  removed: WorkspaceFolder[];
}
// Assigned by the discovery under test before any test invokes them.
interface WatcherCallbacks {
  create: UriCallback;
  change: UriCallback;
  delete: UriCallback;
}
interface WorkspaceCallbacks extends WatcherCallbacks {
  folders: (change: FolderChange) => void;
}
interface FileSystemWatcher extends Disposable {
  glob: RelativePattern;
  callbacks: WatcherCallbacks;
  onDidCreate: (callback: UriCallback) => Disposable;
  onDidChange: (callback: UriCallback) => Disposable;
  onDidDelete: (callback: UriCallback) => Disposable;
}
type NativeWatchCallback = (event: string, filename: string | null) => void;
interface NativeWatcher extends EventEmitter {
  parent: string;
  options: Record<string, unknown>;
  callback: NativeWatchCallback;
  closed: boolean;
  close: () => void;
}
export type DiscoveryOperation =
  | ["nativeWatch", string, Record<string, unknown>]
  | ["nativeClose", number]
  | ["dispose", string]
  | ["watch", RelativePattern]
  | ["findFiles", ...unknown[]]
  | ["configuration", string, string, string | undefined];
/** The surface of `WorkspaceLspConfigDiscovery` these tests drive. */
export interface WorkspaceConfigDiscovery {
  readonly hasConfig: boolean;
  readonly hasRootConfig: boolean;
  findNearConfig: () => Promise<boolean>;
  refresh: (generation?: number) => Promise<void>;
  watch: (onChange: (reason: string) => void) => Disposable[];
}
interface DiscoveryOptions {
  sourceText?: string;
  nativeWatchError?: Error;
  projectConfigFiles?: string[];
  filesExclude?: unknown;
}

interface RelativePattern {
  baseUri: FileUri;
  pattern: string;
}

export function fileUri(pathname: string, scheme = "file"): FileUri {
  return { scheme, path: pathname, fsPath: pathname, toString: () => `${scheme}://${pathname}` };
}

function workspaceFolder(pathname: string | FileUri, index = 0): WorkspaceFolder {
  const uri = typeof pathname === "string" ? fileUri(pathname) : pathname;
  return { uri, name: path.basename(uri.path), index };
}

export function createDiscovery(
  findFiles: () => Promise<FileUri[]> = async () => [],
  initialFolders: readonly (string | FileUri)[] = ["/workspace"],
  {
    sourceText = source,
    nativeWatchError,
    projectConfigFiles = [],
    filesExclude,
  }: DiscoveryOptions = {},
) {
  const body = stripTypeScriptTypes(sourceText, { mode: "transform" })
    .replace(/^import[\s\S]*?;\n/gm, "")
    .replace("export class WorkspaceLspConfigDiscovery", "class WorkspaceLspConfigDiscovery");

  const operations: DiscoveryOperation[] = [];
  const trace: string[] = [];
  const callbacks = {} as WorkspaceCallbacks;
  const watchers: FileSystemWatcher[] = [];
  const nativeWatchers: NativeWatcher[] = [];
  const nativeFs = {
    ...fs,
    watch: (parent: string, options: Record<string, unknown>, callback: NativeWatchCallback) => {
      operations.push(["nativeWatch", parent, options]);
      if (nativeWatchError) throw nativeWatchError;
      const watcher = new EventEmitter() as NativeWatcher;
      const index = nativeWatchers.length;
      Object.assign(watcher, { parent, options, callback, closed: false });
      watcher.close = () => {
        if (watcher.closed) return;
        watcher.closed = true;
        operations.push(["nativeClose", index]);
        watcher.emit("close");
      };
      nativeWatchers.push(watcher);
      return watcher;
    },
  };
  const disposable = (name: string): Disposable => ({
    dispose: () => operations.push(["dispose", name]),
  });
  const workspace = {
    workspaceFolders: initialFolders.map(workspaceFolder),
    getWorkspaceFolder: (uri: FileUri) =>
      workspace.workspaceFolders
        .filter(
          ({ uri: folder }) =>
            uri.scheme === folder.scheme &&
            (uri.path === folder.path || uri.path.startsWith(`${folder.path}/`)),
        )
        .sort((left, right) => right.uri.path.length - left.uri.path.length)[0],
    createFileSystemWatcher: (glob: RelativePattern) => {
      operations.push(["watch", glob]);
      const index = watchers.length;
      const prefix = index === 0 ? "" : `${index}:`;
      const handlers: WatcherCallbacks = index === 0 ? callbacks : ({} as WatcherCallbacks);
      const watcher: FileSystemWatcher = {
        glob,
        callbacks: handlers,
        dispose: () => operations.push(["dispose", `${prefix}watcher`]),
        onDidCreate: (callback: UriCallback) => {
          handlers.create = callback;
          return disposable(`${prefix}create`);
        },
        onDidChange: (callback: UriCallback) => {
          handlers.change = callback;
          return disposable(`${prefix}change`);
        },
        onDidDelete: (callback: UriCallback) => {
          handlers.delete = callback;
          return disposable(`${prefix}delete`);
        },
      };
      watchers.push(watcher);
      return watcher;
    },
    onDidChangeWorkspaceFolders: (callback: (change: FolderChange) => void) => {
      callbacks.folders = callback;
      return disposable("folders");
    },
    findFiles: (...arguments_: unknown[]) => {
      operations.push(["findFiles", ...arguments_]);
      return findFiles();
    },
    getConfiguration: (section: string, scope?: FileUri) => ({
      get: (key: string) => {
        operations.push(["configuration", section, key, scope?.fsPath]);
        return filesExclude;
      },
    }),
  };
  class RelativePattern {
    baseUri: FileUri;
    pattern: string;
    constructor(baseUri: FileUri | WorkspaceFolder, pattern: string) {
      this.baseUri = ("uri" in baseUri ? baseUri.uri : undefined) ?? (baseUri as FileUri);
      this.pattern = pattern;
    }
  }
  const context = vm.createContext({
    fs: nativeFs,
    path,
    workspace,
    Uri: {
      file: fileUri,
      joinPath: (uri: FileUri, part: string) => fileUri(path.posix.join(uri.path, part)),
    },
    RelativePattern,
    WORKSPACE_PROJECT_CONFIG_FILES: projectConfigFiles,
    WORKSPACE_PROJECT_CONFIG_GLOB: CONFIG_GLOB,
    describeCapabilities: () => "original description",
    trace,
  });
  new vm.Script(body).runInContext(context);
  const discovery: WorkspaceConfigDiscovery = runVmProgram(
    "workspace-config-discovery.js",
    context,
  );
  const setFolders = (paths: readonly string[]) => {
    const previous = workspace.workspaceFolders;
    const next = paths.map(workspaceFolder);
    workspace.workspaceFolders = next;
    callbacks.folders({
      added: next.filter((folder) => !previous.some((old) => old.uri.path === folder.uri.path)),
      removed: previous.filter((folder) => !next.some((item) => item.uri.path === folder.uri.path)),
    });
  };
  return { discovery, operations, callbacks, trace, watchers, nativeWatchers, setFolders };
}
