import { afterAll, beforeAll, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { type Browser, launch } from "puppeteer-core";
import {
  chromeLaunchOptions,
  closeChrome,
} from "../../../scripts/testing/chrome";

let browser: Browser;

beforeAll(async () => {
  browser = await launch(chromeLaunchOptions());
});

afterAll(() => closeChrome(browser));

it("reaches the place though content loads above what shows", async () => {
  const built = await Bun.build({
    entrypoints: [
      fileURLToPath(new URL("../src/routing/scrollMemory.ts", import.meta.url)),
    ],
    target: "browser",
  });
  const source = (await built.outputs[0]?.text()) ?? "";
  const page = await browser.newPage();
  await page.setViewport({ height: 600, width: 800 });
  await page.setContent(
    `<!doctype html><body style="margin:0"><div id="above"></div>${'<p style="height:100px;margin:0">Row</p>'.repeat(14)}<div id="below"></div></body>`,
  );
  const scrolled = await page.evaluate(async (code) => {
    const url = URL.createObjectURL(
      new Blob([code], { type: "text/javascript" }),
    );
    const { createScrollMemory } = await import(url);
    /** Scroll anchoring, then resize observers, run as a frame is drawn. */
    const drawn = () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    const grow = async (id: string, height: number) => {
      const part = document.getElementById(id);
      if (part) part.style.height = `${height}px`;
      await drawn();
      return window.scrollY;
    };
    // The page was 1500px down when left, and is not yet that tall.
    await grow("below", 2000);
    const memory = createScrollMemory(window);
    window.scrollTo(0, 1500);
    memory.leave("list");
    await grow("below", 0);
    memory.restore("list");
    await drawn();
    return [
      window.scrollY,
      await grow("above", 300),
      await grow("below", 2000),
      // There, what loads above keeps what shows in place again.
      await grow("above", 400),
    ];
  }, source);
  await page.close();
  expect(scrolled).toEqual([800, 1100, 1500, 1600]);
});
