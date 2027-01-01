import type {
  Business,
  BusinessListing,
} from "@balebase/validators/businesses";
import { useClipboard } from "../shared/useClipboard";

export function formatEin(ein: string) {
  return /^\d{9}$/.test(ein) ? `${ein.slice(0, 2)}-${ein.slice(2)}` : ein;
}

export function formatDuns(duns: string) {
  return /^\d{9}$/.test(duns)
    ? `${duns.slice(0, 2)}-${duns.slice(2, 5)}-${duns.slice(5)}`
    : duns;
}

/** The identifiers a business offers to copy, as the notice names them. */
type BusinessIdentifier = "DUNS number" | "EIN";

/** A business's copyable identifiers, formatted as they are displayed. */
export function businessIdentifiers(business: Business) {
  return [
    {
      id: "ein",
      identifier: "EIN",
      value: business.ein ? formatEin(business.ein) : null,
    },
    {
      id: "duns",
      identifier: "DUNS number",
      value: business.duns ? formatDuns(business.duns) : null,
    },
  ] satisfies {
    id: string;
    identifier: BusinessIdentifier;
    value: string | null;
  }[];
}

export type CopyIdentifier = (
  identifier: BusinessIdentifier,
  value: string,
) => void;

/** Copies an identifier from the row menu or the detail page alike. */
export function useIdentifierCopy() {
  const { copy, notice } = useClipboard();
  const onCopy: CopyIdentifier = (identifier, value) =>
    void copy(
      value,
      `${identifier} copied.`,
      `Could not copy the ${identifier}. Please try again.`,
    );
  return { copyNotice: notice, onCopy };
}

/** One line: street, then city with state and ZIP; blank parts are skipped. */
export function formatBusinessAddress(
  business: Pick<Business, "city" | "state" | "streetAddress" | "zip">,
) {
  const region = [business.state, business.zip].filter(Boolean).join(" ");
  const location = [business.city, region].filter(Boolean).join(", ");
  return [business.streetAddress, location].filter(Boolean).join(", ");
}

export interface BusinessListState {
  /** The add form was opened on demand while businesses already exist. */
  adding: boolean;
  data: BusinessListing | undefined;
  /** Counts businesses deleted from the list; each joins Deleted businesses. */
  deletions: number;
  error: string | undefined;
  /** The load in flight. Only it can finish, and a change supersedes it. */
  loading: number | undefined;
  notice: string | undefined;
}

export type BusinessListEvent =
  | { type: "loadStarted"; request: number }
  | { type: "loaded"; data: BusinessListing; request: number }
  /** `gone`: the server refused the list, so what it showed goes too. */
  | { type: "loadFailed"; gone: boolean; message: string; request: number }
  | { type: "addOpened" }
  | { type: "addCancelled" }
  | { type: "created"; business: Business }
  | { type: "updated"; business: Business }
  | { type: "deleted"; id: string }
  | { type: "failed"; message: string };

export const initialBusinessListState: BusinessListState = {
  adding: false,
  data: undefined,
  deletions: 0,
  error: undefined,
  loading: 0,
  notice: undefined,
};

function withBusinesses(
  state: BusinessListState,
  change: (businesses: Business[]) => Business[],
  notice: string,
): BusinessListState {
  return {
    ...state,
    data: state.data
      ? { ...state.data, businesses: change(state.data.businesses) }
      : state.data,
    error: undefined,
    loading: undefined,
    notice,
  };
}

/**
 * The business list page's transitions. A created business folds the on-demand
 * add form away again; a failure leaves it open with the entered values.
 */
export function businessListReducer(
  state: BusinessListState,
  event: BusinessListEvent,
): BusinessListState {
  switch (event.type) {
    case "loadStarted":
      // A page shown again has no news left to tell.
      return {
        ...state,
        error: undefined,
        loading: event.request,
        notice: undefined,
      };
    case "loaded":
      if (event.request !== state.loading) return state;
      return { ...state, data: event.data, loading: undefined };
    case "loadFailed":
      if (event.request !== state.loading) return state;
      return {
        ...state,
        data: event.gone ? undefined : state.data,
        error: event.message,
        loading: undefined,
      };
    case "addOpened":
      return { ...state, adding: true };
    case "addCancelled":
      return { ...state, adding: false };
    case "created":
      return {
        ...withBusinesses(
          state,
          (businesses) => [event.business, ...businesses],
          "Business added.",
        ),
        adding: false,
      };
    case "updated":
      return withBusinesses(
        state,
        (businesses) =>
          businesses.map((business) =>
            business.id === event.business.id ? event.business : business,
          ),
        "Business updated.",
      );
    case "deleted":
      return {
        ...withBusinesses(
          state,
          (businesses) =>
            businesses.filter((business) => business.id !== event.id),
          "Business deleted.",
        ),
        deletions: state.deletions + 1,
      };
    case "failed":
      return { ...state, error: event.message, notice: undefined };
  }
}
