/**
 * Marks the file row that the active editor tab is showing.
 *
 * The host sends one active row per view; which repo it belongs to is resolved
 * once per repo section, so rows themselves only need to compare their own
 * identity against the context value.
 */

import { createContext, useContext, useEffect, useRef, type RefObject } from 'react';

import { matchesActiveFile, type ActiveFileRef } from '../activeFile';

/** The row the active tab shows within the surrounding repo, if any. */
export const ActiveFileContext = createContext<ActiveFileRef | null>(null);

export interface ActiveFileRowState {
	/** Whether this row is the one the active tab shows. */
	active: boolean;
	/** Attach to the row element so it can be scrolled into view. */
	ref: RefObject<HTMLDivElement | null>;
}

/**
 * Tells a file row whether it is the active one, and reveals it when it
 * becomes active — `block: 'nearest'` leaves an already-visible row where it
 * is, so stepping through diffs doesn't jump the sidebar around.
 */
export function useActiveFileRow(row: ActiveFileRef): ActiveFileRowState {
	const active = matchesActiveFile(useContext(ActiveFileContext), row);
	const ref = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		const element = ref.current;
		// jsdom has no layout and no scrollIntoView; component tests still run.
		if (!active || typeof element?.scrollIntoView !== 'function') return;
		element.scrollIntoView({ block: 'nearest' });
	}, [active]);

	return { active, ref };
}
