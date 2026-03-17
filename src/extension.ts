import * as vscode from 'vscode';
import * as path from 'path';

export function activate(context: vscode.ExtensionContext) {
    console.log('Code Breaker is now active!');

    let disposable = vscode.commands.registerCommand('codebreaker.start', () => {
        CodeBreakerPanel.createOrShow(context);
    });

    context.subscriptions.push(disposable);
}

export function deactivate() {}

class CodeBreakerPanel {
    public static currentPanel: CodeBreakerPanel | undefined;
    public static readonly viewType = 'codebreaker';

    private readonly _panel: vscode.WebviewPanel;
    private readonly _extensionUri: vscode.Uri;
    private readonly _context: vscode.ExtensionContext;
    private _disposables: vscode.Disposable[] = [];
    
    private _document: vscode.TextDocument | undefined;
    private _originalText: string | undefined;

    public static createOrShow(context: vscode.ExtensionContext) {
        const editor = vscode.window.activeTextEditor || vscode.window.visibleTextEditors[0];
        const column = editor ? editor.viewColumn : undefined;

        if (CodeBreakerPanel.currentPanel) {
            CodeBreakerPanel.currentPanel._panel.reveal(column);
            return;
        }

        const panel = vscode.window.createWebviewPanel(
            CodeBreakerPanel.viewType,
            'Code Breaker',
            column || vscode.ViewColumn.One,
            {
                enableScripts: true,
                localResourceRoots: [
                    vscode.Uri.joinPath(context.extensionUri, 'dist'),
                    vscode.Uri.joinPath(context.extensionUri, 'media')
                ]
            }
        );

        CodeBreakerPanel.currentPanel = new CodeBreakerPanel(panel, context);
    }

    private constructor(panel: vscode.WebviewPanel, context: vscode.ExtensionContext) {
        this._panel = panel;
        this._context = context;
        this._extensionUri = context.extensionUri;

        this._update();
        this._extractAndSendCodeBlocks();

        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);

        this._panel.webview.onDidReceiveMessage(
            message => {
                switch (message.command) {
                    case 'block-destroyed':
                        this._handleBlockDestroyed(message.data);
                        return;
                    case 'save-highscore':
                        this._context.globalState.update('codebreaker.highscore', message.score);
                        return;
                    case 'game-over':
                    case 'game-win':
                        this._restoreCode(true);
                        return;
                    case 'game-restart':
                        this._restoreCode(false);
                        return;
                    case 'close-panel':
                        this.dispose();
                        return;
                }
            },
            null,
            this._disposables
        );
    }

    private _extractAndSendCodeBlocks() {
        const editor = vscode.window.activeTextEditor || vscode.window.visibleTextEditors[0];
        const blocks = [];

        if (editor) {
            this._document = editor.document;
            this._originalText = this._document.getText();
            const document = editor.document;

            for (let i = 0; i < document.lineCount; i++) {
                const line = document.lineAt(i);
                const text = line.text.trim();
                if (text.length > 0) {
                    // Determine indentation to preserve logical structure if wanted
                    const firstNonWhitespace = line.firstNonWhitespaceCharacterIndex;
                    blocks.push({
                        text: text,
                        line: i,
                        indent: firstNonWhitespace
                    });
                }
            }
            
            // If document was completely empty of text
            if (blocks.length === 0) {
                blocks.push({ text: "// FILE IS EMPTY. BREAK THIS TO WIN!", line: 0, indent: 0 });
            }
        } else {
            // Provide a fallback block if no editor is open
            blocks.push({ text: "// NO ACTIVE FILE DETECTED.", line: 0, indent: 0 });
            blocks.push({ text: "// PLEASE OPEN A SOURCE FILE TO PLAY WITH REAL CODE!", line: 1, indent: 0 });
            for (let i = 2; i <= 8; i++) {
                blocks.push({ text: `function dummyTarget${i}() { return ${i * 10}; }`, line: i, indent: 0 });
            }
        }

        // Get highscore
        const highScore = this._context.globalState.get<number>('codebreaker.highscore', 0);

        // Send blocks to the webview
        this._panel.webview.postMessage({
            command: 'init-blocks',
            blocks: blocks,
            highScore: highScore
        });
    }

    private _handleBlockDestroyed(data: any) {
        // data should contain { line }
        if (this._document) {
            if (data.line < this._document.lineCount) {
                const line = this._document.lineAt(data.line);
                const edit = new vscode.WorkspaceEdit();
                const range = line.range;
                edit.delete(this._document.uri, range);
                vscode.workspace.applyEdit(edit);
            }
        }
    }

    private _restoreCode(showMessage: boolean) {
        if (this._document && this._originalText !== undefined) {
             const edit = new vscode.WorkspaceEdit();
             const fullRange = new vscode.Range(
                 this._document.positionAt(0),
                 this._document.positionAt(this._document.getText().length)
             );
             edit.replace(this._document.uri, fullRange, this._originalText);
             
             vscode.workspace.applyEdit(edit).then(success => {
                 if (success && showMessage) {
                     vscode.window.showInformationMessage("We will never harm user code!");
                 }
             });
        }
    }

    public dispose() {
        this._restoreCode(false);
        CodeBreakerPanel.currentPanel = undefined;

        this._panel.dispose();

        while (this._disposables.length) {
            const x = this._disposables.pop();
            if (x) {
                x.dispose();
            }
        }
    }

    private _update() {
        const webview = this._panel.webview;
        this._panel.webview.html = this._getHtmlForWebview(webview);
    }

    private _getHtmlForWebview(webview: vscode.Webview) {
        // The script path
        const scriptUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this._extensionUri, 'dist', 'webview', 'game.js')
        );
        const failSoundUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this._extensionUri, 'media', 'fahhhhh.mp3')
        );
        const winSoundUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this._extensionUri, 'media', 'the-winner-takes-all-c.mp3')
        );

        // HTML
        return `<!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Code Breaker</title>
                <style>
                    body, html {
                        margin: 0;
                        padding: 0;
                        width: 100%;
                        height: 100%;
                        background-color: var(--vscode-editor-background, #1e1e1e);
                        color: var(--vscode-editor-foreground, #cccccc);
                        overflow: hidden;
                        font-family: var(--vscode-editor-font-family, "Consolas", monospace);
                    }
                    #gameCanvas {
                        display: block;
                        width: 100%;
                        height: 100%;
                    }
                    #uiLayer {
                        position: absolute;
                        top: 10px;
                        left: 10px;
                        right: 10px;
                        display: flex;
                        justify-content: space-between;
                        pointer-events: none;
                    }
                    .ui-element {
                        background: rgba(0, 0, 0, 0.5);
                        padding: 5px 10px;
                        border-radius: 4px;
                        pointer-events: auto;
                    }
                    #toggleModeBtn {
                        cursor: pointer;
                        background: var(--vscode-button-background);
                        color: var(--vscode-button-foreground);
                        border: none;
                        padding: 5px 10px;
                        border-radius: 2px;
                    }
                    #toggleModeBtn:hover {
                        background: var(--vscode-button-hoverBackground);
                    }
                    .chaos-active {
                        background: #d13a3a !important;
                        color: white !important;
                    }
                    #gameOverLayer {
                        position: absolute;
                        top: 0;
                        left: 0;
                        width: 100%;
                        height: 100%;
                        display: none;
                        flex-direction: column;
                        justify-content: center;
                        align-items: center;
                        background: rgba(0,0,0,0.8);
                        z-index: 10;
                    }
                </style>
            </head>
            <body>
                <div id="uiLayer">
                    <div class="ui-element">Score: <span id="scoreDisplay">0</span></div>
                    <div class="ui-element">High Score: <span id="highScoreDisplay">0</span></div>
                </div>
                
                <div id="menuLayer" style="position: absolute; top:0; left:0; width:100%; height:100%; display: flex; flex-direction: column; justify-content: center; align-items: center; background: rgba(0,0,0,0.85); z-index: 20;">
                    <h1 style="font-size: 3em; margin-bottom: 10px; color: #0095DD; text-shadow: 0 0 10px #0095DD;">CODE BREAKER</h1>
                    <h2 style="margin-bottom: 40px;">Because rewriting it is easier than reading it.</h2>
                    <button id="playBtn" style="padding: 15px 30px; font-size: 20px; font-weight: bold; cursor: pointer; background: #0095DD; color: white; border: none; border-radius: 5px; box-shadow: 0 0 15px #0095DD;">PLAY</button>
                </div>
                
                <div id="gameOverLayer">
                    <h1 id="gameOverMsg">Game Over</h1>
                    <div style="display:flex; flex-direction:row;">
                        <button id="restartBtn" style="padding: 15px 30px; font-size: 20px; font-weight: bold; cursor: pointer; background: #0095DD; color: white; border: none; border-radius: 5px; box-shadow: 0 0 15px #0095DD; margin-top:20px; margin-right: 15px;">Restart</button>
                        <button id="backBtn" style="padding: 15px 30px; font-size: 20px; font-weight: bold; cursor: pointer; background: #555; color: white; border: none; border-radius: 5px; box-shadow: 0 0 15px #555; margin-top:20px;">Back to Code</button>
                    </div>
                    <audio id="failSound" src="${failSoundUri}"></audio>
                    <audio id="winSound" src="${winSoundUri}"></audio>
                </div>
                <canvas id="gameCanvas"></canvas>
                <script src="${scriptUri}"></script>
            </body>
            </html>`;
    }
}
