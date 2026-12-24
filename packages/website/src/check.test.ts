/// <reference types="bun" />
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// `tsc` reads `.astro` files only through the content mapper that
// tsconfig.json names. Without that entry it skips them and still succeeds, so
// this runs the real `check` script on a copy of the package with one added
// page. The copy keeps its place under the workspace root, where `tsc` is
// installed.
const source = resolve(import.meta.dir, "..");
const inputs = ["src", "astro.config.ts", "package.json", "tsconfig.json"];
let root = "";
let copy = "";

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "balebase-website-check-")));
  copy = join(root, "packages/website");
  mkdirSync(join(copy, "node_modules"), { recursive: true });
  symlinkSync(
    resolve(source, "../../node_modules"),
    join(root, "node_modules"),
  );
  for (const input of inputs)
    cpSync(join(source, input), join(copy, input), { recursive: true });
  // Link the packages one by one, so the copy keeps its own tool caches.
  for (const name of readdirSync(join(source, "node_modules")))
    if (name === ".bin" || !name.startsWith("."))
      symlinkSync(
        join(source, "node_modules", name),
        join(copy, "node_modules", name),
      );
});

afterAll(() => rmSync(root, { force: true, recursive: true }));

// One run covers both directions, since it takes seconds of every core while
// other packages' tests run: each planted error is reported, and nothing else.
test("the check reports type errors in each part of a page", () => {
  writeFileSync(
    join(copy, "src/pages/probe.astro"),
    `---
import BaseLayout from "../layouts/BaseLayout.astro";
const count: number = "frontmatter";
---
<BaseLayout description="Probe" title={1}>{count}</BaseLayout>
<script>
  const count: number = "script";
  console.log(count);
</script>
`,
  );
  const { exitCode, stderr, stdout } = Bun.spawnSync(
    [process.execPath, "run", "check"],
    { cwd: copy, stderr: "pipe", stdout: "pipe" },
  );
  const output = `${stdout}${stderr}`;
  expect(exitCode, output).not.toBe(0);
  const errors = [
    ...output.matchAll(/^(.+)\((\d+),\d+\): error (TS\d+)/gm),
  ].map(([, file, line, code]) => `${file}:${line} ${code}`);
  expect(errors, output).toEqual([
    "src/pages/probe.astro:3 TS2322",
    "src/pages/probe.astro:5 TS2322",
    "src/pages/probe.astro:7 TS2322",
  ]);
}, 60_000);
