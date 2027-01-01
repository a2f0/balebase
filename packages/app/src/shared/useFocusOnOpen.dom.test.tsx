import { expect, it } from "bun:test";
import { Activity } from "react";
import { installDom } from "../testing/dom";
import { useFocusOnOpen } from "./useFocusOnOpen";

const { mount } = installDom();

function Form({ open = true }: { open?: boolean }) {
  const field = useFocusOnOpen<HTMLInputElement>({ open, select: true });
  return <input defaultValue="Receipts" ref={field} />;
}

const blur = () => (document.activeElement as HTMLElement | null)?.blur();

it("focuses the field and selects its text as the form opens", async () => {
  const { container } = await mount(<Form />);
  const field = container.querySelector("input");
  expect(document.activeElement).toBe(field as Element);
  expect(field?.selectionEnd).toBe("Receipts".length);
});

it("leaves focus alone for a form that is simply there, until it opens", async () => {
  const view = await mount(<Form open={false} />);
  expect(document.activeElement).toBe(document.body);
  await view.render(<Form />);
  expect(document.activeElement?.tagName).toBe("INPUT");
});

it("leaves focus alone when its page is shown again", async () => {
  const page = (mode: "hidden" | "visible") => (
    <Activity mode={mode}>
      <Form />
    </Activity>
  );
  const view = await mount(page("visible"));
  blur();
  await view.render(page("hidden"));
  await view.render(page("visible"));
  expect(document.activeElement).toBe(document.body);
});
