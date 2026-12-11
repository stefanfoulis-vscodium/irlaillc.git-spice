/**
 * Unit tests for activeFile.ts
 *
 * Pins the mapping from a diff tab's URI pair back to the sidebar row that
 * opened it, for every pair the extension builds (commit, branch,
 * working copy) including the added/deleted shapes where the identifying ref
 * moves to the left-hand side.
 */

import * as assert from 'assert';
import type { Uri } from 'vscode';

import { resolveActiveFile, type ActiveFileContext, type UriLike } from '../../stackView/activeFile';
import { EMPTY_TREE_SHA, buildCommitDiffUris, buildGitUri, buildWorkingCopyDiffUris } from '../../utils/diffUri';

const REPO = '/work/repo';
const NESTED_REPO = '/work/repo/vendor/lib';
const SHA = 'a'.repeat(40);
const MERGE_BASE = 'b'.repeat(40);
const BRANCH = 'feat-a';
const FILE = 'src/app/main.ts';

/** Stand-in for `vscode.Uri`: scheme/fsPath/query are read, `with` is called by buildGitUri. */
function fileUri(fsPath: string): Uri {
	const uri = {
		scheme: 'file',
		fsPath,
		query: '',
		with: (changes: { scheme?: string; query?: string }) => ({ ...fileUri(fsPath), ...changes }),
	};
	return uri as unknown as Uri;
}

/** The repo file every case diffs, as an absolute `file:` URI. */
function repoFile(repo = REPO, path = FILE): Uri {
	return fileUri(`${repo}/${path}`);
}

function context(overrides: Partial<ActiveFileContext> = {}): ActiveFileContext {
	return {
		repoRoots: [REPO, NESTED_REPO],
		branchNames: new Set([BRANCH, 'main']),
		mergeBaseBranches: new Map([[MERGE_BASE, BRANCH]]),
		...overrides,
	};
}

/**
 * Mirrors `buildBranchFileDiffUris` (private to branchFileHandlers, which
 * cannot be imported here because it calls into `vscode` at runtime).
 */
function branchDiffUris(uri: Uri, status: 'A' | 'D' | 'M'): { left: UriLike; right: UriLike } {
	if (status === 'A') return { left: buildGitUri(uri, EMPTY_TREE_SHA), right: buildGitUri(uri, BRANCH) };
	if (status === 'D') return { left: buildGitUri(uri, MERGE_BASE), right: buildGitUri(uri, EMPTY_TREE_SHA) };
	return { left: buildGitUri(uri, MERGE_BASE), right: buildGitUri(uri, BRANCH) };
}

describe('resolveActiveFile', () => {
	describe('commit diffs', () => {
		it('maps a modified file to its commit row', () => {
			const { left, right } = buildCommitDiffUris(repoFile(), SHA, 'M');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: REPO,
				file: { kind: 'commit', sha: SHA, path: FILE },
			});
		});

		it('maps an added file to its commit row', () => {
			const { left, right } = buildCommitDiffUris(repoFile(), SHA, 'A');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: REPO,
				file: { kind: 'commit', sha: SHA, path: FILE },
			});
		});

		it('maps a deleted file to its commit row via the parent ref', () => {
			const { left, right } = buildCommitDiffUris(repoFile(), SHA, 'D');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: REPO,
				file: { kind: 'commit', sha: SHA, path: FILE },
			});
		});
	});

	describe('branch diffs', () => {
		it('maps a modified file to its branch row', () => {
			const { left, right } = branchDiffUris(repoFile(), 'M');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: REPO,
				file: { kind: 'branch', branchName: BRANCH, path: FILE },
			});
		});

		it('maps an added file to its branch row', () => {
			const { left, right } = branchDiffUris(repoFile(), 'A');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: REPO,
				file: { kind: 'branch', branchName: BRANCH, path: FILE },
			});
		});

		it('maps a deleted file to its branch row through the merge-base index', () => {
			const { left, right } = branchDiffUris(repoFile(), 'D');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: REPO,
				file: { kind: 'branch', branchName: BRANCH, path: FILE },
			});
		});

		it('highlights nothing for a deleted file whose merge-base is unknown', () => {
			const { left, right } = branchDiffUris(repoFile(), 'D');
			const ctx = context({ mergeBaseBranches: new Map() });

			assert.strictEqual(resolveActiveFile(left, right, ctx), undefined);
		});

		it('highlights nothing for a ref that is neither a sha nor a known branch', () => {
			const uri = repoFile();
			const left = buildGitUri(uri, MERGE_BASE);
			const right = buildGitUri(uri, 'deleted-branch');

			assert.strictEqual(resolveActiveFile(left, right, context()), undefined);
		});
	});

	describe('working copy diffs', () => {
		it('maps an unstaged change to the unstaged row', () => {
			const { left, right } = buildWorkingCopyDiffUris(repoFile(), false, 'M');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: REPO,
				file: { kind: 'working', staged: false, path: FILE },
			});
		});

		it('maps an untracked file to the unstaged row', () => {
			const { left, right } = buildWorkingCopyDiffUris(repoFile(), false, 'U');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: REPO,
				file: { kind: 'working', staged: false, path: FILE },
			});
		});

		it('maps a staged change to the staged row', () => {
			const { left, right } = buildWorkingCopyDiffUris(repoFile(), true, 'M');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: REPO,
				file: { kind: 'working', staged: true, path: FILE },
			});
		});

		it('maps a staged addition to the staged row', () => {
			const { left, right } = buildWorkingCopyDiffUris(repoFile(), true, 'A');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: REPO,
				file: { kind: 'working', staged: true, path: FILE },
			});
		});

		it('maps a staged deletion to the staged row via the HEAD ref', () => {
			const { left, right } = buildWorkingCopyDiffUris(repoFile(), true, 'D');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: REPO,
				file: { kind: 'working', staged: true, path: FILE },
			});
		});
	});

	describe('repo attribution', () => {
		it('attributes a file to the innermost repo containing it', () => {
			const { left, right } = buildCommitDiffUris(repoFile(NESTED_REPO), SHA, 'M');

			assert.deepStrictEqual(resolveActiveFile(left, right, context()), {
				repoId: NESTED_REPO,
				file: { kind: 'commit', sha: SHA, path: FILE },
			});
		});

		it('highlights nothing for a file outside every repo', () => {
			const { left, right } = buildCommitDiffUris(fileUri('/elsewhere/notes.ts'), SHA, 'M');

			assert.strictEqual(resolveActiveFile(left, right, context()), undefined);
		});
	});

	describe('tabs that are not sidebar diffs', () => {
		it('highlights nothing without a right-hand side', () => {
			assert.strictEqual(resolveActiveFile(undefined, undefined, context()), undefined);
		});

		it('highlights nothing for a non-git, non-file URI', () => {
			const untitled: UriLike = { scheme: 'untitled', fsPath: `${REPO}/${FILE}`, query: '' };

			assert.strictEqual(resolveActiveFile(undefined, untitled, context()), undefined);
		});

		it('highlights nothing for a git URI without the extension query', () => {
			const bare: UriLike = { scheme: 'git', fsPath: `${REPO}/${FILE}`, query: '' };

			assert.strictEqual(resolveActiveFile(undefined, bare, context()), undefined);
		});

		it('highlights nothing for a git URI with an unreadable query', () => {
			const broken: UriLike = { scheme: 'git', fsPath: `${REPO}/${FILE}`, query: 'ref=HEAD' };

			assert.strictEqual(resolveActiveFile(undefined, broken, context()), undefined);
		});
	});
});
