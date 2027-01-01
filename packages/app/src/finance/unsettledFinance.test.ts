import { expect, it } from "bun:test";
import type { FinanceData } from "@balebase/validators/finance";
import { financeData, financeDomTransaction } from "./financeFixture";
import { withUnsettledCategories } from "./unsettledFinance";

const category = (id: string, transactionCount: number) => ({
  id,
  name: id,
  slug: id,
  transactionCount,
  transactionCountsByYear: [],
});
const data: FinanceData = {
  ...financeData,
  categories: [category("meals", 1), category("travel", 0)],
  transactions: [
    financeDomTransaction("Coffee", { expenseCategoryId: "meals" }),
    financeDomTransaction("Taxi"),
  ],
};

it("moves transactions and their categories' counts", () => {
  const shown = withUnsettledCategories(
    data,
    new Map([
      ["Coffee", null],
      ["Taxi", "travel"],
      // Not among the transactions shown.
      ["Elsewhere", "travel"],
    ]),
  );
  expect(shown?.transactions.map((row) => row.expenseCategoryId)).toEqual([
    null,
    "travel",
  ]);
  expect(shown?.categories.map((row) => row.transactionCount)).toEqual([0, 1]);
});

it("returns data that already has the categories as it is", () => {
  expect(withUnsettledCategories(data, new Map([["Coffee", "meals"]]))).toBe(
    data,
  );
  expect(withUnsettledCategories(data, new Map())).toBe(data);
});
