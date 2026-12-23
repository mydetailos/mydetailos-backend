import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withOwnBusinessName } from "../src/lib/org-business-settings.js";

describe("org-business-settings", () => {
  it("keeps the name the owner saved", () => {
    assert.equal(withOwnBusinessName({ businessName: "Shine Studio" }, "Org").businessName, "Shine Studio");
  });

  it("uses the workshop's own name when none is saved or only the platform default", () => {
    assert.equal(withOwnBusinessName(null, "Org").businessName, "Org");
    assert.equal(withOwnBusinessName({ businessName: "MY DETAIL OS" }, "Org").businessName, "Org");
  });
});
