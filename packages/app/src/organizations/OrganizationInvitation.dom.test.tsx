import { expect, it } from "bun:test";
import { act } from "react";
import { installDom } from "../testing/dom";
import { addWorkspaceGuard } from "../workspace/navigationGuard";
import { OrganizationInvitation } from "./OrganizationInvitation";

const { mount, respond } = installDom({ url: "http://localhost:5173/" });

it("accepts an invitation only once background saves let the session change", async () => {
  const accepted: string[] = [];
  respond((url) => {
    if (url.pathname.endsWith("/accept-invitation")) {
      accepted.push(url.pathname);
      return Response.json({ invitation: {}, member: {} });
    }
    return Response.json({
      email: "sam@example.com",
      expiresAt: "2030-01-01T00:00:00.000Z",
      id: "invitation",
      inviterEmail: "jordan@example.com",
      organizationName: "Harborline Electric",
      role: "member",
    });
  });
  let joined = 0;
  const { container } = await mount(
    <OrganizationInvitation
      invitationId="invitation"
      onAccepted={async () => {
        joined++;
      }}
      onNavigate={() => undefined}
      onUseAnotherAccount={() => undefined}
    />,
  );
  await act(async () => Bun.sleep(5));
  const accept = async () => {
    const button = [...container.querySelectorAll("button")].find(
      ({ textContent }) => textContent === "Accept invitation",
    );
    if (!button) throw new Error("Missing Accept invitation");
    await act(async () => {
      button.click();
      await Bun.sleep(5);
    });
  };

  const release = addWorkspaceGuard(() => false);
  await accept();
  release();
  expect(accepted).toEqual([]);
  expect(joined).toBe(0);

  await accept();
  expect(accepted).toHaveLength(1);
  expect(joined).toBe(1);
  expect(container.textContent).toContain("Welcome to Harborline Electric");
});
