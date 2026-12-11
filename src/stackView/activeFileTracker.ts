/**
 * Keeps the webview's file-row highlight in step with the active editor tab.
 *
 * VS Code exposes the open tabs (not just visible editors), which is what the
 * highlight needs: stepping through diffs changes the active tab without
 * necessarily opening a text editor. Only diff tabs map to a row — a plain file
 * editor deliberately highlights nothing, since the same file appears in many
 * rows and none of them is the one being viewed.
 */

import * as vscode from 'vscode';

import { resolveActiveFile, type ActiveFileContext, type ActiveFileSelection } from './activeFile';

/** What the tracker needs from the view provider. */
export interface ActiveFileTrackerHost {
	/** Repo roots, branch names and merge-bases of the current state. */
	getActiveFileContext(): ActiveFileContext;
	/** Sends a message to every attached webview. */
	broadcast(message: unknown): void;
}

export class ActiveFileTracker implements vscode.Disposable {
	private readonly disposables: vscode.Disposable[] = [];

	constructor(private readonly host: ActiveFileTrackerHost) {
		this.disposables.push(
			vscode.window.tabGroups.onDidChangeTabs(() => this.publish()),
			vscode.window.tabGroups.onDidChangeTabGroups(() => this.publish()),
		);
	}

	/**
	 * Posts the row the active tab belongs to, or a null file to clear the
	 * highlight. Also called after a state push so a freshly opened (or
	 * re-rendered) sidebar shows the highlight without waiting for a tab change.
	 */
	publish(): void {
		const selection = this.resolve();
		this.host.broadcast({ type: 'activeFile', repoId: selection?.repoId, file: selection?.file ?? null });
	}

	private resolve(): ActiveFileSelection | undefined {
		const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
		if (!(input instanceof vscode.TabInputTextDiff)) return undefined;
		return resolveActiveFile(input.original, input.modified, this.host.getActiveFileContext());
	}

	dispose(): void {
		for (const d of this.disposables) d.dispose();
		this.disposables.length = 0;
	}
}
