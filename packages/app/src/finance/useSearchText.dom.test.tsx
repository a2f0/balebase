import { expect, it } from "bun:test";
import { act, useState } from "react";
import { holdTimers, installDom } from "../testing/dom";
import { searchPauseMs, useSearchText } from "./useSearchText";

const { fill, mount } = installDom();
let saves: string[] = [];
let change: (saved: string) => void = () => undefined;
/** Whether a save takes until `change` to reach the address. */
let slow = false;

function Search() {
  const [saved, setSaved] = useState("");
  const [save] = useState(() => (text: string) => {
    saves.push(text);
    if (!slow) setSaved(text);
  });
  const [text, type] = useSearchText(saved, save);
  change = setSaved;
  return <input onChange={(event) => type(event.target.value)} value={text} />;
}

async function mountSearch() {
  saves = [];
  slow = false;
  const { container } = await mount(<Search />);
  const field = container.querySelector("input");
  if (!field) throw new Error("Missing search field");
  return field;
}

it("shows text as it is typed and saves it once typing pauses", async () => {
  using pauses = holdTimers(searchPauseMs);
  const field = await mountSearch();
  await fill(field, "ca");
  await fill(field, "cafe");
  expect(field.value).toBe("cafe");
  expect(saves).toEqual([]);
  await pauses.fire();
  expect(saves).toEqual(["cafe"]);
  expect(field.value).toBe("cafe");
});

it("keeps what is typed while a save is on its way", async () => {
  using pauses = holdTimers(searchPauseMs);
  const field = await mountSearch();
  slow = true;
  await fill(field, "ca");
  await pauses.fire();
  await fill(field, "caf");
  await act(async () => change("ca"));
  expect(field.value).toBe("caf");
  await pauses.fire();
  expect(saves).toEqual(["ca", "caf"]);
  await act(async () => change("caf"));
  expect(field.value).toBe("caf");
  await act(async () => change(""));
  expect(field.value).toBe("");
});

it("gives way to text saved elsewhere, such as by Back", async () => {
  using pauses = holdTimers(searchPauseMs);
  const field = await mountSearch();
  await fill(field, "cafe");
  await act(async () => change("tea"));
  expect(field.value).toBe("tea");
  await pauses.fire();
  expect(saves).toEqual([]);
});

it("stays empty when the address drops text it had saved", async () => {
  using pauses = holdTimers(searchPauseMs);
  const field = await mountSearch();
  await fill(field, "cafe");
  await pauses.fire();
  await act(async () => change(""));
  expect(field.value).toBe("");
  await pauses.fire();
  expect(saves).toEqual(["cafe"]);
});
