import { useCallback, useState } from "react";

/** Rows a list shows at first, and adds each time it reaches the end. */
const pageSize = 250;

export type ListPaging = ReturnType<typeof useListPaging>;

/**
 * How many rows each of Finance's lists shows, by what it lists, so Back to
 * one shows as many as it did and the page can scroll to where it was.
 */
export function useListPaging() {
  const [shown, setShown] = useState<ReadonlyMap<string, number>>(new Map());
  return {
    showMore: useCallback(async (list: string) => {
      setShown((current) =>
        new Map(current).set(list, (current.get(list) ?? pageSize) + pageSize),
      );
      return true;
    }, []),
    shownIn: (list: string) => shown.get(list) ?? pageSize,
  };
}
