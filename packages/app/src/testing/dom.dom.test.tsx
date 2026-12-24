import { expect, spyOn, test } from "bun:test";
import { installDom } from "../testing/dom";

const { render } = installDom();

function Rows({ names }: { names: string[] }) {
  return names.map((name) => <p key={name}>{name}</p>);
}

test("renders update without React's performance tracks", async () => {
  using measure = spyOn(performance, "measure");
  using timeStamp = spyOn(console, "timeStamp");
  const { container } = await render(<Rows names={["First"]} />);
  await render(<Rows names={["First", "Second"]} />);
  expect(container.textContent).toBe("FirstSecond");
  expect(measure).not.toHaveBeenCalled();
  expect(timeStamp).not.toHaveBeenCalled();
});
