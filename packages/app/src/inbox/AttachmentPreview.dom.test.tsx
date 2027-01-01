import { expect, it } from "bun:test";
import { Activity } from "react";
import { installDom } from "../testing/dom";
import { AttachmentPreviewTile } from "./AttachmentPreview";

const { click, mount, settle } = installDom();
const attachment = { filename: "receipt.png", size: 2048 };
const tile = (
  <AttachmentPreviewTile
    attachment={attachment}
    kind="image"
    url="/receipt.png"
  />
);
const preview = () =>
  document.querySelector<HTMLDialogElement>("dialog.previewDialog");

it("opens and closes the preview", async () => {
  await mount(tile);
  await click("Preview receipt.png");
  expect(preview()?.open).toBe(true);
  preview()?.close();
  await settle();
  expect(preview()).toBeNull();
});

it("closes the preview with its page, so it blocks no other", async () => {
  const page = (mode: "hidden" | "visible") => (
    <Activity mode={mode}>{tile}</Activity>
  );
  const view = await mount(page("visible"));
  await click("Preview receipt.png");
  await view.render(page("hidden"));
  expect(document.querySelector("dialog[open]")).toBeNull();
  await settle();
  await view.render(page("visible"));
  expect(preview()).toBeNull();
});
