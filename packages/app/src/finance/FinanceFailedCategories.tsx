import { Button, Toast } from "@balebase/ui/react";
import type { CategoryQueue } from "./categoryQueue";
import type { CategoryChoice, FailedChoices } from "./categoryQueueState";

/** How many names a failure spells out before counting the rest. */
const namedTitles = 2;

/** Category changes that did not save; their rows show what they had. */
export function FinanceFailedCategories({
  failed: { choices, error },
  queue,
}: {
  failed: FailedChoices;
  queue: CategoryQueue;
}) {
  return (
    <Toast
      actions={
        <>
          <Button onClick={() => queue.retry()} size="sm">
            Retry
          </Button>
          <Button onClick={() => queue.dismiss()} size="sm" variant="ghost">
            Dismiss
          </Button>
        </>
      }
      title={error}
      tone="danger"
    >
      Category not saved for {failedTitles(choices)}.
    </Toast>
  );
}

/** Names the transactions: “Shell (3), Coffee, and 2 more”. */
function failedTitles(choices: readonly CategoryChoice[]) {
  const counts = new Map<string, number>();
  for (const { title } of choices)
    counts.set(title, (counts.get(title) ?? 0) + 1);
  const named = [...counts].slice(0, namedTitles);
  const rest = named.reduce((left, [, count]) => left - count, choices.length);
  return new Intl.ListFormat("en").format([
    ...named.map(([title, count]) =>
      count > 1 ? `${title} (${count})` : title,
    ),
    ...(rest ? [`${rest} more`] : []),
  ]);
}
