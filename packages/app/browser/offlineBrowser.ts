import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, launch, type Page } from "puppeteer-core";
import { build } from "vite";
import {
  chromeLaunchOptions,
  closeChrome,
} from "../../../scripts/testing/chrome";
import type {} from "./offlineAppFixture";

/**
 * Builds the offline app fixture, serves it with `api` answering /api/
 * requests, and runs `run` against it in Chrome.
 */
export async function withOfflineBrowser(
  run: (page: Page, browser: Browser, directory: string) => Promise<void>,
  api: (request: Request) => Response | Promise<Response> = () =>
    Response.json({ error: "Not available" }, { status: 503 }),
) {
  const directory = mkdtempSync(join(tmpdir(), "offline-editing-"));
  await build({
    configFile: false,
    logLevel: "warn",
    oxc: { jsx: { development: false } },
    build: {
      outDir: join(directory, "dist"),
      emptyOutDir: true,
      lib: {
        entry: new URL("./offlineAppFixture.tsx", import.meta.url).pathname,
        formats: ["es"],
        fileName: () => "fixture.js",
      },
    },
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env.VITE_API_URL": '""',
      "import.meta.env.PROD": "false",
    },
  });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path.startsWith("/api/")) return api(request);
      const file = Bun.file(join(directory, "dist", path));
      if (await file.exists()) return new Response(file);
      return new Response(
        '<!doctype html><div id="root"></div><script type="module" src="/fixture.js"></script>',
        { headers: { "content-type": "text/html" } },
      );
    },
  });
  let browser: Browser | undefined;
  try {
    browser = await launch(chromeLaunchOptions());
    const page = await browser.newPage();
    await page.goto(server.url.href);
    await page.waitForFunction(() => Boolean(window.offlineTest));
    await run(page, browser, directory);
  } finally {
    await closeChrome(browser);
    await server.stop(true);
    rmSync(directory, { recursive: true, force: true });
  }
}

/** Clicks the enabled button labelled `label` once it appears. */
export function press(page: Page, label: string) {
  return pressElement(page, "button:not(:disabled)", label);
}

/** Clicks the link labelled `label` once it appears. */
export function pressLink(page: Page, label: string) {
  return pressElement(page, "a", label);
}

async function pressElement(page: Page, selector: string, label: string) {
  await page.waitForFunction(
    (selector, text) =>
      [...document.querySelectorAll(selector)].some(
        (element) => element.textContent?.trim() === text,
      ),
    { polling: 100 },
    selector,
    label,
  );
  await page.evaluate(
    (selector, text) =>
      [...document.querySelectorAll<HTMLElement>(selector)]
        .find((element) => element.textContent?.trim() === text)
        ?.click(),
    selector,
    label,
  );
}

let revision = 0;

/** The parts of a sent operation a stub server replies from. */
export interface AppliedOperation {
  answers?: Record<string, { at: string; value: string }>;
  formId?: string;
  completion?: unknown;
  id: string;
  type: string;
}

/**
 * The API's reply to an operation it applied: a form write answers with
 * the server's copy, holding the answers it sent.
 */
export function appliedReply(operation: AppliedOperation) {
  if (operation.type !== "formStart" && operation.type !== "formSave")
    return { resourceId: operation.id };
  const formId = operation.formId ?? operation.id;
  revision += 1;
  return {
    form: {
      answers: Object.fromEntries(
        Object.entries(operation.answers ?? {}).map(
          ([itemId, { at, value }]) => [
            itemId,
            { at, value, version: operation.id },
          ],
        ),
      ),
      deleted: false,
      id: formId,
      revision,
      status: operation.completion ? "completed" : "in_progress",
    },
    resourceId: formId,
  };
}
