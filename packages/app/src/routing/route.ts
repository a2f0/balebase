/** The history entry on screen, as the workspace and its pages read it. */
export interface Route {
  /** Whether coming here left unsaved work behind, to be discarded. */
  readonly abandoned: boolean;
  /** Names the entry for good, unlike `position`. */
  readonly entry: string;
  readonly pathname: string;
  /** The entry's place in the tab's history, which a later entry can reuse. */
  readonly position: number;
  readonly search: string;
  /** How the workspace came to it. */
  readonly via: "load" | "pop" | "push" | "replace";
}

export interface NavigateOptions {
  /**
   * Changes the current entry instead of adding one, so Back skips what it
   * showed: for a filter, sort, or tab, which refine the page on screen. The
   * page stays scrolled where it is.
   */
  replace?: boolean;
}

export type Navigate = (path: string, options?: NavigateOptions) => void;

/**
 * Steps back if the entry before this one shows a path `accepts` does, and
 * reports whether it did. Back returns to a list as it was left, which a new
 * entry for the same list could not.
 */
export type StepBack = (accepts: IsPage) => boolean;

/** Whether an address shows the page meant, whatever its filters. */
export type IsPage = (pathname: string, search: string) => boolean;
