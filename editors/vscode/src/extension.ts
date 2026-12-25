import * as vscode from 'vscode';
import * as cp from 'child_process';
import * as path from 'path';

class NexusTreeItem extends vscode.TreeItem {
  constructor(
    label: string,
    description?: string,
    collapsibleState: vscode.TreeItemCollapsibleState = vscode.TreeItemCollapsibleState.None,
    public readonly children?: NexusTreeItem[]
  ) {
    super(label, collapsibleState);
    this.description = description;
  }
}

class NexusExplorerProvider implements vscode.TreeDataProvider<NexusTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<NexusTreeItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private cachedRoot: NexusTreeItem[] = [];

  refresh(): void {
    this.cachedRoot = [];
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: NexusTreeItem): vscode.TreeItem {
    return element;
  }

  async getChildren(element?: NexusTreeItem): Promise<NexusTreeItem[]> {
    if (element?.children) {
      return element.children;
    }
    if (this.cachedRoot.length > 0) {
      return this.cachedRoot;
    }

    const cfg = vscode.workspace.getConfiguration('nexus');
    const bin = cfg.get<string>('binaryPath') || 'nexus';
    const args = buildClientArgs(cfg, ['mesh', 'status']);

    try {
      const out = await execNexus(bin, args);
      const parsed = JSON.parse(out);
      const nodes: NexusTreeItem[] = [];
      if (Array.isArray(parsed.nodes)) {
        for (const n of parsed.nodes) {
          nodes.push(
            new NexusTreeItem(
              String(n.node_id || n.id || 'node'),
              `${n.state || 'online'} ${n.mesh_ipv4 || ''}`.trim()
            )
          );
        }
      }
      const quorumLabel = parsed.quorum_healthy ? 'Healthy' : 'Degraded';
      this.cachedRoot = [
        new NexusTreeItem(
          `Cluster Quorum`,
          quorumLabel,
          vscode.TreeItemCollapsibleState.Expanded,
          nodes.length > 0 ? nodes : [new NexusTreeItem('No peer records returned')]
        )
      ];
    } catch (err) {
      this.cachedRoot = [
        new NexusTreeItem(
          'Nexus Daemon Offline / Unconfigured',
          err instanceof Error ? err.message.slice(0, 60) : String(err)
        )
      ];
    }
    return this.cachedRoot;
  }
}

function buildClientArgs(cfg: vscode.WorkspaceConfiguration, base: string[]): string[] {
  const args = [...base];
  const api = cfg.get<string>('apiUrl');
  const opKey = cfg.get<string>('operatorKeyPath');
  const tlsCa = cfg.get<string>('tlsCaPath');
  if (api) args.push('--api', api);
  if (opKey) args.push('--operator-key', opKey);
  if (tlsCa) args.push('--tls-ca', tlsCa);
  return args;
}

function execNexus(bin: string, args: string[], cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    cp.execFile(bin, args, { cwd, timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr.trim() || err.message));
      } else {
        resolve(stdout);
      }
    });
  });
}

/**
 * Lightweight zero-dependency LSP 3.17 JSON-RPC stdio client driving `nexus lsp`.
 */
class NexusLspBridge implements vscode.Disposable {
  private proc: cp.ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private buffer = Buffer.alloc(0);
  private pending = new Map<number, (result: any) => void>();
  private diagnostics = vscode.languages.createDiagnosticCollection('nexus-lsp');

  constructor(private readonly bin: string, private readonly output: vscode.OutputChannel) {}

  start(rootUri: string): void {
    try {
      this.proc = cp.spawn(this.bin, ['lsp'], { stdio: ['pipe', 'pipe', 'pipe'] });
      this.proc.stdout.on('data', (chunk: Buffer) => this.onData(chunk));
      this.proc.stderr.on('data', (chunk: Buffer) => this.output.append(chunk.toString('utf8')));
      this.proc.on('exit', () => {
        this.proc = null;
      });
      this.request('initialize', {
        processId: process.pid,
        rootUri,
        capabilities: {
          textDocument: {
            publishDiagnostics: {},
            hover: { contentFormat: ['markdown', 'plaintext'] },
            completion: { completionItem: { snippetSupport: true } }
          }
        }
      }).then(() => this.notify('initialized', {}));
    } catch (e) {
      this.output.appendLine(`[nexus-lsp] failed to launch '${this.bin} lsp': ${e}`);
    }
  }

  private send(msg: Record<string, unknown>): void {
    if (!this.proc?.stdin.writable) return;
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...msg }), 'utf8');
    const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'utf8');
    this.proc.stdin.write(Buffer.concat([header, body]));
  }

  request(method: string, params: Record<string, unknown>): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.send({ id, method, params });
    });
  }

  notify(method: string, params: Record<string, unknown>): void {
    this.send({ method, params });
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const sep = this.buffer.indexOf('\r\n\r\n');
      if (sep < 0) break;
      const hdr = this.buffer.slice(0, sep).toString('ascii');
      const match = /Content-Length:\s*(\d+)/i.exec(hdr);
      if (!match) {
        this.buffer = this.buffer.slice(sep + 4);
        continue;
      }
      const len = parseInt(match[1], 10);
      if (this.buffer.length < sep + 4 + len) break;
      const raw = this.buffer.slice(sep + 4, sep + 4 + len).toString('utf8');
      this.buffer = this.buffer.slice(sep + 4 + len);
      try {
        this.handleMessage(JSON.parse(raw));
      } catch {
        // Ignore malformed frame
      }
    }
  }

  private handleMessage(msg: any): void {
    if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
      const fn = this.pending.get(msg.id)!;
      this.pending.delete(msg.id);
      fn(msg.result);
      return;
    }
    if (msg.method === 'textDocument/publishDiagnostics' && msg.params?.uri) {
      const uri = vscode.Uri.parse(msg.params.uri);
      const items = (msg.params.diagnostics || []).map((d: any) => {
        const range = new vscode.Range(
          d.range?.start?.line || 0,
          d.range?.start?.character || 0,
          d.range?.end?.line || 0,
          d.range?.end?.character || 1
        );
        const sev =
          d.severity === 1
            ? vscode.DiagnosticSeverity.Error
            : d.severity === 2
              ? vscode.DiagnosticSeverity.Warning
              : vscode.DiagnosticSeverity.Information;
        const diag = new vscode.Diagnostic(range, String(d.message || ''), sev);
        diag.source = 'nexus-lsp';
        return diag;
      });
      this.diagnostics.set(uri, items);
    }
  }

  dispose(): void {
    this.diagnostics.dispose();
    if (this.proc) {
      this.notify('shutdown', {});
      this.notify('exit', {});
      this.proc.kill();
      this.proc = null;
    }
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('Aerea-Nexus');
  const explorer = new NexusExplorerProvider();
  context.subscriptions.push(
    output,
    vscode.window.registerTreeDataProvider('nexusExplorer', explorer)
  );

  const cfg = vscode.workspace.getConfiguration('nexus');
  const bin = cfg.get<string>('binaryPath') || 'nexus';

  if (cfg.get<boolean>('enableLsp', true)) {
    const lsp = new NexusLspBridge(bin, output);
    const rootUri = vscode.workspace.workspaceFolders?.[0]?.uri.toString() || '';
    lsp.start(rootUri);
    context.subscriptions.push(lsp);

    const isSupported = (doc: vscode.TextDocument) =>
      doc.fileName.endsWith('nexus.toml') ||
      doc.languageId === 'surql' ||
      doc.languageId === 'graphql' ||
      doc.languageId === 'html';

    context.subscriptions.push(
      vscode.workspace.onDidOpenTextDocument((doc) => {
        if (!isSupported(doc)) return;
        lsp.notify('textDocument/didOpen', {
          textDocument: {
            uri: doc.uri.toString(),
            languageId: doc.languageId,
            version: doc.version,
            text: doc.getText()
          }
        });
      }),
      vscode.workspace.onDidChangeTextDocument((ev) => {
        if (!isSupported(ev.document)) return;
        lsp.notify('textDocument/didChange', {
          textDocument: { uri: ev.document.uri.toString(), version: ev.document.version },
          contentChanges: [{ text: ev.document.getText() }]
        });
      }),
      vscode.languages.registerHoverProvider(
        [{ language: 'surql' }, { language: 'html' }, { pattern: '**/nexus.toml' }],
        {
          async provideHover(doc, pos) {
            const res = await lsp.request('textDocument/hover', {
              textDocument: { uri: doc.uri.toString() },
              position: { line: pos.line, character: pos.character }
            });
            const value = res?.contents?.value;
            return value ? new vscode.Hover(new vscode.MarkdownString(value)) : null;
          }
        }
      ),
      vscode.languages.registerCompletionItemProvider(
        [{ language: 'surql' }, { language: 'html' }, { pattern: '**/nexus.toml' }],
        {
          async provideCompletionItems(doc, pos) {
            const res = await lsp.request('textDocument/completion', {
              textDocument: { uri: doc.uri.toString() },
              position: { line: pos.line, character: pos.character }
            });
            const items = Array.isArray(res) ? res : res?.items || [];
            return items.map((it: any) => {
              const ci = new vscode.CompletionItem(String(it.label));
              ci.detail = it.detail;
              ci.documentation = it.documentation ? new vscode.MarkdownString(String(it.documentation)) : undefined;
              return ci;
            });
          }
        },
        '-',
        ':',
        '$',
        '#',
        '.'
      )
    );
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('nexus.refreshExplorer', () => explorer.refresh()),
    vscode.commands.registerCommand('nexus.meshStatus', async () => {
      const c = vscode.workspace.getConfiguration('nexus');
      const b = c.get<string>('binaryPath') || 'nexus';
      try {
        const out = await execNexus(b, buildClientArgs(c, ['mesh', 'status']));
        output.show(true);
        output.appendLine(out);
      } catch (e) {
        vscode.window.showErrorMessage(`Nexus mesh status failed: ${e}`);
      }
    }),
    vscode.commands.registerCommand('nexus.runSurrealQuery', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const query = editor.selection.isEmpty
        ? editor.document.getText()
        : editor.document.getText(editor.selection);
      const c = vscode.workspace.getConfiguration('nexus');
      const b = c.get<string>('binaryPath') || 'nexus';
      try {
        const out = await execNexus(b, buildClientArgs(c, ['db', 'query', query]));
        output.show(true);
        output.appendLine(out);
      } catch (e) {
        vscode.window.showErrorMessage(`NexusDb query failed: ${e}`);
      }
    }),
    vscode.commands.registerCommand('nexus.validateManifest', async () => {
      const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      if (!root) return;
      const c = vscode.workspace.getConfiguration('nexus');
      const b = c.get<string>('binaryPath') || 'nexus';
      try {
        const out = await execNexus(b, ['check', '-m', path.join(root, 'nexus.toml')], root);
        vscode.window.showInformationMessage('nexus.toml manifest valid!');
        output.appendLine(out);
      } catch (e) {
        vscode.window.showErrorMessage(`nexus.toml validation failed: ${e}`);
      }
    }),
    vscode.commands.registerCommand('nexus.initMcpConfig', async () => {
      const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      const c = vscode.workspace.getConfiguration('nexus');
      const b = c.get<string>('binaryPath') || 'nexus';
      try {
        const out = await execNexus(b, ['mcp', 'init-config', '--editor', 'vscode'], root);
        vscode.window.showInformationMessage('Generated .vscode/mcp.json for Nexus-IO MCP!');
        output.appendLine(out);
      } catch (e) {
        vscode.window.showErrorMessage(`nexus mcp init-config failed: ${e}`);
      }
    })
  );
}

export function deactivate(): void {}
