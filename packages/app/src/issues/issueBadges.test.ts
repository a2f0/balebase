import { describe, expect, it } from "bun:test";
import { issuePriorityTone, issueStatusTone } from "./issueBadges";

describe("issue badge tones", () => {
  it("maps issue priorities consistently", () => {
    expect(issuePriorityTone("critical")).toBe("danger");
    expect(issuePriorityTone("high")).toBe("danger");
    expect(issuePriorityTone("medium")).toBe("warning");
    expect(issuePriorityTone("low")).toBe("neutral");
    expect(issuePriorityTone("unknown")).toBe("neutral");
  });

  it("maps issue statuses consistently", () => {
    expect(issueStatusTone("open")).toBe("warning");
    expect(issueStatusTone("resolved")).toBe("success");
  });
});
