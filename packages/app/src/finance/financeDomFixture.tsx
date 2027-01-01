import { afterEach } from "bun:test";
import { DialogHost } from "@balebase/ui/react";
import type {
  FinanceData,
  FinanceTransaction,
} from "@balebase/validators/finance";
import type { FinancePeriod } from "@balebase/validators/rules";
import { act, type ReactNode } from "react";
import type { installDom } from "../testing/dom";
import { IntersectionObserverFixture } from "../testing/intersectionObserver";
import { addressOf } from "../testing/visits";
import { Finance } from "./Finance";

type InstalledFinanceDom = Pick<
  ReturnType<typeof installDom>,
  "clickLink" | "link" | "mount" | "respond" | "window"
>;
type Handler = Parameters<InstalledFinanceDom["respond"]>[0];
type FinanceDomWindow = InstalledFinanceDom["window"];

/**
 * Whether a request reached `handler` for the change feed (each load reads
 * it once) rather than for the summary.
 */
export function isFeed(url: URL) {
  return (
    url.pathname.endsWith("/api/finance") &&
    !url.searchParams.has("transactions")
  );
}

/**
 * Answers Finance's requests from `handler`, which answers the plain
 * listing (`GET /api/finance`) with everything, as tests did before devices
 * kept transactions: the summary request gets that listing, and the change
 * feed is worked out from it against what the device was last sent.
 */
function respondWithFeed(
  respondFetch: InstalledFinanceDom["respond"],
  handler: Handler,
) {
  const sent: Map<string, FinanceTransaction>[] = [];
  respondFetch(async (url, init) => {
    if (!url.pathname.endsWith("/api/finance/transactions/changes"))
      return handler(url, init);
    const response = await handler(new URL("/api/finance", url), init);
    if (!response.ok) return response;
    const listing = (await response.json()) as FinanceData;
    const current = new Map(listing.transactions.map((row) => [row.id, row]));
    const cursor = url.searchParams.get("cursor");
    const previous =
      cursor === null ? new Map() : (sent[Number(cursor)] ?? new Map());
    sent.push(current);
    return Response.json({
      cursor: String(sent.length - 1),
      more: false,
      organizationId: "organization",
      userId: "person",
      removedIds: [...previous.keys()].filter((id) => !current.has(id)),
      reset: false,
      transactions: [...current.values()],
    });
  });
}

function findButton(container: HTMLElement, label: string) {
  const match = [
    ...container.querySelectorAll<HTMLButtonElement>("button"),
  ].find((item) =>
    item.matches(".financeAccount")
      ? item.querySelector(".financeAccountName")?.textContent === label
      : item.textContent?.trim() === label,
  );
  if (!match) throw new Error(`Missing button: ${label}`);
  return match;
}

async function clickButton(
  container: HTMLElement,
  dom: FinanceDomWindow,
  label: string,
) {
  await act(async () => {
    findButton(container, label).dispatchEvent(
      new dom.MouseEvent("click", { bubbles: true }) as unknown as MouseEvent,
    );
  });
}

function menuItems() {
  return [...document.querySelectorAll('[role="menuitem"]')].map(
    (item) => item.textContent,
  );
}

async function chooseMenuItem(label: string) {
  const item = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
  ].find((element) => element.textContent === label);
  if (!item) throw new Error(`Missing menu item: ${label}`);
  await act(async () => item.click());
}

async function openMenu(container: HTMLElement, name: string) {
  const trigger = container.querySelector<HTMLButtonElement>(
    `[aria-label="Actions for ${name}"]`,
  );
  if (!trigger) throw new Error(`No menu for ${name}`);
  await act(async () => trigger.click());
}

function moneyTotalsOf(container: HTMLElement) {
  return [...container.querySelectorAll(".financeTransactionTotals dd")].map(
    (amount) => amount.textContent,
  );
}

function rowNamesOf(container: HTMLElement) {
  return [...container.querySelectorAll(".financeTransactionName")].map(
    (row) => row.textContent,
  );
}

function selectedAccountsOf(container: HTMLElement) {
  return [
    ...container.querySelectorAll(
      '.financeAccount[aria-pressed="true"] .financeAccountName',
    ),
  ].map((node) => node.textContent);
}

async function typeSearch(
  container: HTMLElement,
  dom: FinanceDomWindow,
  value: string,
) {
  const input = container.querySelector<HTMLInputElement>(
    'input[type="search"]',
  );
  if (!input) throw new Error("Missing transaction search");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      dom.HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(
      new dom.Event("input", { bubbles: true }) as unknown as Event,
    );
  });
}

async function selectSort(
  container: HTMLElement,
  dom: FinanceDomWindow,
  value: string,
) {
  const select = container.querySelector<HTMLSelectElement>(
    ".financeTransactionSort select",
  );
  if (!select) throw new Error("Missing transaction sort");
  await act(async () => {
    select.value = value;
    select.dispatchEvent(
      new dom.Event("change", { bubbles: true }) as unknown as Event,
    );
  });
}

/**
 * Creates DOM test helpers bound to the caller's `installDom` instance.
 * Call once at the top level of a test file: registers an `afterEach` hook
 * that clears `IntersectionObserverFixture.instances`.
 */
export function createFinanceDomHarness({
  clickLink,
  link,
  mount: installMount,
  respond: respondFetch,
  window: dom,
}: InstalledFinanceDom) {
  let container: HTMLElement;
  let currentPath = "";

  afterEach(() => {
    IntersectionObserverFixture.instances.length = 0;
  });

  async function mount(node: ReactNode) {
    const view = await installMount(node);
    container = view.container;
    return view;
  }

  /** Renders Finance at an address; the result navigates as Back or a link would. */
  async function mountFinance(
    pathname = "/finance",
    opensByPayee = false,
    opensPeriod: FinancePeriod = "allTime",
    categorizesAtOnce = true,
  ) {
    const page = (path: string) => {
      currentPath = path;
      return (
        <>
          <Finance
            {...addressOf(path)}
            categorizesAtOnce={categorizesAtOnce}
            onNavigate={navigate}
            opensByPayee={opensByPayee}
            opensPeriod={opensPeriod}
          />
          <DialogHost />
        </>
      );
    };
    const view = await mount(page(pathname));
    function navigate(path: string) {
      view.root.render(page(path));
    }
    return (path: string) => act(async () => navigate(path));
  }

  return {
    get container() {
      return container;
    },
    get currentPath() {
      return currentPath;
    },
    button: (label: string) => findButton(container, label),
    choose: chooseMenuItem,
    click: (label: string) => clickButton(container, dom, label),
    /** Clicks the link with this text. */
    follow: (label: string) =>
      act(async () => {
        clickLink(link(label, container));
      }),
    menuItems,
    moneyTotals: () => moneyTotalsOf(container),
    mount,
    mountFinance,
    openRowMenu: (name: string) => openMenu(container, name),
    respond: (handler: Handler) => respondWithFeed(respondFetch, handler),
    rowNames: () => rowNamesOf(container),
    searchHistory: (value: string) => typeSearch(container, dom, value),
    selectedAccounts: () => selectedAccountsOf(container),
    sortHistory: (value: string) => selectSort(container, dom, value),
  };
}
