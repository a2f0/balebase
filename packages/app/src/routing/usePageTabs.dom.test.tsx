import { expect, it } from "bun:test";
import { SectionTabs } from "@balebase/ui/react";
import { act } from "react";
import { installDom } from "../testing/dom";
import { TestPage } from "../testing/TestPage";
import { usePageQuery } from "./usePageQuery";
import { usePageTabs } from "./usePageTabs";

const { click, mount } = installDom();
let change: ReturnType<typeof usePageQuery>["change"] = () => undefined;

function Record({ locked = false }: { locked?: boolean }) {
  const sections = usePageTabs([
    { id: "members", label: "Members" },
    !locked && { id: "forms", label: "Forms" },
    { id: "activity", label: "Activity" },
  ]);
  ({ change } = usePageQuery());
  return (
    <>
      <SectionTabs label="Sections">{sections.tabs}</SectionTabs>
      {sections.panel("members", "Everyone")}
      {sections.panel("forms", "Inspections")}
      {sections.panel("activity", "History")}
    </>
  );
}

async function open(path: string, record = <Record />) {
  const moves: string[] = [];
  const { container } = await mount(
    <TestPage onMove={(path) => moves.push(path)} path={path}>
      {record}
    </TestPage>,
  );
  const shown = () =>
    container.querySelector('[role="tabpanel"]:not([hidden])')?.textContent;
  return { moves, shown };
}

it("keeps the chosen tab in the address, and the first out of it", async () => {
  const { moves, shown } = await open("/projects/p1?from=map");
  expect(shown()).toBe("Everyone");
  await click("Forms");
  expect(shown()).toBe("Inspections");
  await click("Members");
  expect(shown()).toBe("Everyone");
  expect(moves).toEqual([
    "/projects/p1?from=map&tab=forms",
    "/projects/p1?from=map",
  ]);
});

it("opens the tab the address names, if the person has it", async () => {
  expect((await open("/projects/p1?tab=forms")).shown()).toBe("Inspections");
  const locked = <Record locked />;
  const { shown } = await open("/projects/p1?tab=forms", locked);
  expect(shown()).toBe("Everyone");
});

it("adds up changes made before the page renders", async () => {
  const { moves } = await open("/projects/p1");
  await act(async () => {
    change({ tab: "forms" });
    change({ q: "roof" });
  });
  expect(moves.at(-1)).toBe("/projects/p1?tab=forms&q=roof");
});

it("keeps its own tab where there is no address", async () => {
  const { container } = await mount(<Record />);
  await click("Activity");
  expect(
    container.querySelector('[role="tabpanel"]:not([hidden])')?.textContent,
  ).toBe("History");
});
