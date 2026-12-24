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
// these run the real `check` script on a copy of the package with one added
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

function check(page: string) {
  writeFileSync(join(copy, "src/pages/probe.astro"), page);
  const { exitCode, stderr, stdout } = Bun.spawnSync(
    [process.execPath, "run", "check"],
    { cwd: copy, stderr: "pipe", stdout: "pipe" },
  );
  return { exitCode, output: `${stdout}${stderr}` };
}

test("the check accepts a correct page", () => {
  const { exitCode, output } = check(`---
import BaseLayout from "../layouts/BaseLayout.astro";
const count: number = 1;
---
<BaseLayout description="Probe" title="Probe">{count}</BaseLayout>
<script>
  const count: number = 1;
  console.log(count);
</script>
`);
  expect(exitCode, output).toBe(0);
}, 60_000);

test("the check reports type errors in each part of a page", () => {
  const { exitCode, output } = check(`---
import BaseLayout from "../layouts/BaseLayout.astro";
const count: number = "frontmatter";
---
<BaseLayout description="Probe" title={1}>{count}</BaseLayout>
<script>
  const count: number = "script";
  console.log(count);
</script>
`);
  expect(exitCode, output).not.toBe(0);
  const lines = [
    ...output.matchAll(
      /^src\/pages\/probe\.astro\((\d+),\d+\): error TS2322/gm,
    ),
  ].map(([, line]) => Number(line));
  expect(lines, output).toEqual([3, 5, 7]);
}, 60_000);
