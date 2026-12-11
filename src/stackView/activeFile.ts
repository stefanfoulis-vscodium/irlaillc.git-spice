/**
 * Derives which sidebar file row the editor's active diff tab belongs to.
 *
 * Every file row opens a `vscode.diff` of two URIs built by
 * `buildCommitDiffUris`, `buildBranchFileDiffUris` or
 * `buildWorkingCopyDiffUris`. Those URIs are the only trace of where the diff
 * came from, so the row is recovered from them: a `git:` URI carries
 * `{path, ref}` as its JSON query, and the ref separates a commit (a sha) from
 * a branch (a branch name) from the working copy (`~`, `HEAD`, or the file on
 * disk). Deletions are the awkward case — their right side is the empty tree,
 * so the identifying ref sits on the left instead.
 *
 * Pure and free of `vscode` imports so it stays unit-testable.
 */

import { EMPTY_TREE_SHA } from '../utils/diffUri';

/** Git ref for the index, as `buildWorkingCopyDiffUris` writes it. */
const INDEX_REF = '~';

/** A full git object name; branch names are told apart from shas by this. */
const SHA_PATTERN = /^[0-9a-f]{40}$/i;

/** Identifies a single file row in the stack view. */
export type ActiveFileRef =
	| { kind: 'commit'; sha: string; path: string }
	| { kind: 'branch'; branchName: string; path: string }
	| { kind: 'working'; staged: boolean; path: string };

/** The parts of a `vscode.Uri` the derivation reads. */
export interface UriLike {
	readonly scheme: string;
	readonly fsPath: string;
	readonly query: string;
}

/** Repo knowledge needed to interpret a diff's refs. */
export interface ActiveFileContext {
	/** Absolute root path of every repo in the view; also the repo id. */
	repoRoots: readonly string[];
	/** Branch names in the current state — a ref matching one is a branch diff. */
	branchNames: ReadonlySet<string>;
	/** merge-base sha → branch, the only way back to the branch of a deleted file. */
	mergeBaseBranches: ReadonlyMap<string, string>;
}

/** An active file row, scoped to the repo that owns it. */
export interface ActiveFileSelection {
	repoId: string;
	file: ActiveFileRef;
}

/** `{path, ref}` decoded from a `git:` URI query. */
interface GitRef {
	path: string;
	ref: string;
}

/**
 * Resolves the diff shown by the active tab to the sidebar row that opened it.
 *
 * Returns undefined for anything the sidebar does not render a row for: plain
 * file editors, diffs of files outside every known repo, and refs that are
 * neither a sha nor a known branch.
 */
export function resolveActiveFile(
	left: UriLike | undefined,
	right: UriLike | undefined,
	ctx: ActiveFileContext,
): ActiveFileSelection | undefined {
	const rightRef = parseGitUri(right);
	const absolutePath = rightRef?.path ?? (right?.scheme === 'file' ? right.fsPath : undefined);
	if (absolutePath === undefined) return undefined;

	const located = locateInRepo(absolutePath, ctx.repoRoots);
	if (!located) return undefined;

	const file = describeFile({ leftRef: parseGitUri(left)?.ref, rightRef: rightRef?.ref, path: located.path, ctx });
	return file ? { repoId: located.repoId, file } : undefined;
}

/** Whether a rendered row is the one the active tab shows. */
export function matchesActiveFile(active: ActiveFileRef | null | undefined, row: ActiveFileRef): boolean {
	if (!active || active.path !== row.path) return false;
	if (active.kind === 'commit') return row.kind === 'commit' && active.sha === row.sha;
	if (active.kind === 'branch') return row.kind === 'branch' && active.branchName === row.branchName;
	return row.kind === 'working' && active.staged === row.staged;
}

/** Decodes the `{path, ref}` query of a `git:` URI; undefined for any other URI. */
function parseGitUri(uri: UriLike | undefined): GitRef | undefined {
	if (!uri || uri.scheme !== 'git' || uri.query.length === 0) return undefined;
	try {
		const parsed: unknown = JSON.parse(uri.query);
		const { path, ref } = parsed as { path?: unknown; ref?: unknown };
		if (typeof path !== 'string' || typeof ref !== 'string') return undefined;
		return { path, ref };
	} catch {
		return undefined;
	}
}

/** The refs of a diff plus the repo-relative path they describe. */
interface FileQuery {
	leftRef: string | undefined;
	/** undefined when the right side is the file on disk rather than a git ref. */
	rightRef: string | undefined;
	path: string;
	ctx: ActiveFileContext;
}

/** Picks the row kind from the diff's refs. */
function describeFile(query: FileQuery): ActiveFileRef | undefined {
	const { leftRef, rightRef, path } = query;
	// No right-hand ref means the right side is the file on disk: unstaged.
	if (rightRef === undefined) return { kind: 'working', staged: false, path };
	if (rightRef === INDEX_REF) return { kind: 'working', staged: true, path };
	if (rightRef !== EMPTY_TREE_SHA) return describeRef(rightRef, path, query.ctx);
	return describeDeletion(leftRef, path, query.ctx);
}

/** Maps the ref a file's post-change content is read from to its row. */
function describeRef(ref: string, path: string, ctx: ActiveFileContext): ActiveFileRef | undefined {
	if (SHA_PATTERN.test(ref)) return { kind: 'commit', sha: ref, path };
	if (ctx.branchNames.has(ref)) return { kind: 'branch', branchName: ref, path };
	return undefined;
}

/**
 * Maps a deletion — right side is the empty tree — to its row via the left ref:
 * `HEAD` is a staged delete, `<sha>^` a commit, and a bare sha the merge-base
 * of a branch diff, which only the merge-base index can name.
 */
function describeDeletion(
	leftRef: string | undefined,
	path: string,
	ctx: ActiveFileContext,
): ActiveFileRef | undefined {
	if (leftRef === undefined) return undefined;
	if (leftRef === 'HEAD') return { kind: 'working', staged: true, path };
	if (leftRef.endsWith('^')) {
		const sha = leftRef.slice(0, -1);
		return SHA_PATTERN.test(sha) ? { kind: 'commit', sha, path } : undefined;
	}
	const branchName = ctx.mergeBaseBranches.get(leftRef);
	return branchName ? { kind: 'branch', branchName, path } : undefined;
}

/** A file's repo and its path relative to that repo's root, as rows spell it. */
interface RepoLocation {
	repoId: string;
	path: string;
}

/**
 * Finds the innermost repo containing an absolute path (nested repos win).
 * Separators are normalized because git spells paths POSIX-style while
 * `fsPath` uses the platform's.
 */
function locateInRepo(absolutePath: string, repoRoots: readonly string[]): RepoLocation | undefined {
	const filePath = absolutePath.replace(/\\/g, '/');
	let best: RepoLocation | undefined;
	for (const root of repoRoots) {
		const prefix = `${root.replace(/\\/g, '/').replace(/\/$/, '')}/`;
		if (!filePath.startsWith(prefix)) continue;
		const relative = filePath.slice(prefix.length);
		if (best === undefined || relative.length < best.path.length) best = { repoId: root, path: relative };
	}
	return best;
}
