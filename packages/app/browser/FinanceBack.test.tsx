import { afterAll, beforeAll, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { type Browser, launch } from "puppeteer-core";
import {
  chromeLaunchOptions,
  closeChrome,
} from "../../../scripts/testing/chrome";
import { stylesheets } from "./stylesheets";

/** Finance in a browser tab, with what the tests do and ask of it. */
async function openFinance(browser: Browser, path = "/finance") {
  const built = await Bun.build({
    entrypoints: [
      fileURLToPath(new URL("./financeBackFixture.tsx", import.meta.url)),
    ],
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
    target: "browser",
  });
  const source = await built.outputs[0]?.text();
  if (!built.success || !source)
    throw new Error(`Finance Back fixture did not bundle: ${built.logs}`);
  const css = stylesheets(
    ["tokens", "base", "typography", "controls", "surfaces"],
    ["finance"],
  );
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 600 });
  // Back and Forward need a real origin's history.
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    void request.respond({
      contentType: "text/html",
      body: `<!doctype html><html><head><style>${css}</style></head><body><div id="root"></div></body></html>`,
    });
  });
  await page.goto(`https://finance.test${path}`, {
    waitUntil: "domcontentloaded",
  });
  await page.evaluate(async (code) => {
    const url = URL.createObjectURL(
      new Blob([code], { type: "text/javascript" }),
    );
    const { mount } = await import(url);
    URL.revokeObjectURL(url);
    mount(document.getElementById("root"));
  }, source);
  return {
    back: () => page.evaluate(() => history.back()),
    /** Clicks the first link of `kind` that is wholly on screen. */
    clickOnScreen: (kind: string) =>
      page.evaluate((kind) => {
        const link = [
          ...document.querySelectorAll<HTMLAnchorElement>(kind),
        ].find((link) => {
          const { bottom, top } = link.getBoundingClientRect();
          return top >= 0 && bottom <= innerHeight;
        });
        if (!link) throw new Error(`No ${kind} on screen`);
        link.click();
      }, kind),
    /** What shows once the address is `address` and the page has settled. */
    async at(address: string, rows: string, count: number) {
      await page.waitForFunction(
        (address, rows, count) =>
          location.pathname + location.search === address &&
          [...document.querySelectorAll(rows)].filter((row) =>
            row.checkVisibility(),
          ).length === count,
        { timeout: 10_000 },
        address,
        rows,
        count,
      );
      return page.evaluate(() => window.scrollY);
    },
    page,
    /** Scrolls a list past its first page of rows, and returns where to. */
    async scrollInto(rows: string, count: number) {
      const shown = (count: number) =>
        page.waitForFunction(
          (rows, count) => document.querySelectorAll(rows).length === count,
          { timeout: 10_000 },
          rows,
          count,
        );
      await shown(250);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await shown(count);
      await page.evaluate(() =>
        window.scrollTo(0, document.body.scrollHeight * 0.75),
      );
      return page.evaluate(() => window.scrollY);
    },
  };
}

let browser: Browser | undefined;

beforeAll(async () => {
  browser = await launch(chromeLaunchOptions());
});
afterAll(() => closeChrome(browser));

const transactions = ".financeTransaction";
const payees = ".financePayee";

it("returns from a transaction to Finance's rows and scroll on Back", async () => {
  const finance = await openFinance(browser as Browser);
  const left = await finance.scrollInto(transactions, 500);
  expect(left).toBeGreaterThan(10_000);
  await finance.clickOnScreen("a.financeTransactionName");
  await finance.page.waitForSelector(".record", { timeout: 5_000 });
  // The record page is too short to scroll.
  expect(await finance.page.evaluate(() => window.scrollY)).toBe(0);
  await finance.back();
  expect(await finance.at("/finance", transactions, 500)).toBe(left);

  // Forward to the record, then Back to Finance again.
  await finance.page.evaluate(() => history.forward());
  await finance.page.waitForSelector(".record", { timeout: 5_000 });
  await finance.back();
  expect(await finance.at("/finance", transactions, 500)).toBe(left);
}, 30_000);

it("returns from a payee's transaction to the payee, then to the payees", async () => {
  const finance = await openFinance(browser as Browser);
  await finance.page.evaluate(() => {
    const view = [...document.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "By payee",
    );
    if (!view) throw new Error("No payee view");
    view.click();
  });
  const list = "/finance?view=payees";
  const left = await finance.scrollInto(payees, 500);
  expect(left).toBeGreaterThan(5_000);
  await finance.clickOnScreen(`${payees} a.rowTarget`);
  const payee = await finance.page.evaluate(
    () => location.pathname + location.search,
  );
  expect(payee).toMatch(/^\/finance\?payee=Transaction\+\d+&view=payees$/);
  // A page of its own, from the top, with only that payee's transactions.
  expect(await finance.at(payee, transactions, 1)).toBe(0);
  await finance.page.evaluate(() => window.scrollTo(0, 9999));
  await finance.clickOnScreen("a.financeTransactionName");
  await finance.page.waitForSelector(".record", { timeout: 5_000 });
  await finance.back();
  // Its place too, though only a little way down.
  expect(await finance.at(payee, transactions, 1)).toBeGreaterThan(0);
  await finance.back();
  expect(await finance.at(list, payees, 500)).toBe(left);

  // The page's own way back is the same step, and adds no history.
  await finance.clickOnScreen(`${payees} a.rowTarget`);
  await finance.at(payee, transactions, 1);
  const entries = await finance.page.evaluate(() => history.length);
  await finance.clickOnScreen(`a[href="${list}"]`);
  expect(await finance.at(list, payees, 500)).toBe(left);
  expect(await finance.page.evaluate(() => history.length)).toBe(entries);
}, 30_000);

it("returns from a report's category for the dates chosen there", async () => {
  const reports = "/finance/reports";
  const finance = await openFinance(browser as Browser, reports);
  const { page } = finance;
  /** Clicks the first of `kind` a person sees, once one shows. */
  const click = (label: string, kind = "a, button") =>
    page.waitForFunction(
      (label, kind) => {
        const control = [...document.querySelectorAll<HTMLElement>(kind)].find(
          (control) =>
            control.checkVisibility() &&
            control.textContent?.trim().startsWith(label),
        );
        control?.click();
        return Boolean(control);
      },
      { timeout: 5_000 },
      label,
      kind,
    );
  const reached = (address: string) =>
    page.waitForFunction(
      (address) => location.pathname + location.search === address,
      { timeout: 5_000 },
      address,
    );
  const entries = () => page.evaluate(() => history.length);
  const category = `${reports}/category/uncategorized`;

  // Left as it was, the way up is the step back.
  await click("Uncategorized");
  await reached(category);
  const opened = await entries();
  await click("All categories");
  await reached(reports);
  expect(await entries()).toBe(opened);

  // Other dates carry back, rather than the totals' own returning.
  await click("Uncategorized");
  await reached(category);
  await click("Last month");
  await reached(`${category}?period=last-month`);
  await click("All categories");
  await reached(`${reports}?period=last-month`);

  // As they do from one of the category's payees.
  await page.evaluate(() => history.back());
  await reached(`${category}?period=last-month`);
  await click("All time");
  await click("By payee");
  await reached(`${category}?period=all-time&view=payees`);
  await click("Transaction", `${payees} a.rowTarget`);
  await page.waitForFunction(() => location.search.includes("payee="));
  await click("This year");
  await page.waitForFunction(() => location.search.includes("this-year"));
  await click("Uncategorized");
  await reached(`${category}?period=this-year&view=payees`);
}, 30_000);
