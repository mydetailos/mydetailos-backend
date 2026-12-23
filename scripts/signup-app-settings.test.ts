import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildSignupAppSettings } from "../src/lib/signup-app-settings.js";

describe("signup-app-settings", () => {
  const settings = buildSignupAppSettings({
    businessName: "Shine Studio",
    ownerName: "Asha Rao",
    email: "asha@example.com",
    phone: "+919000000000",
  });

  it("fills the details collected at signup", () => {
    assert.equal(settings.businessName, "Shine Studio");
    assert.equal(settings.identityContactName, "Asha Rao");
    assert.equal(settings.businessEmail, "asha@example.com");
    assert.equal(settings.businessPhone, "+919000000000");
    assert.equal(settings.businessWhatsApp, "+919000000000");
  });

  it("starts as not GST registered", () => {
    assert.equal(settings.gstRegistrationStatus, "NOT_REGISTERED");
  });

  it("leaves legal, tax and bank fields blank", () => {
    for (const key of [
      "legalEntity",
      "businessAddress",
      "gstin",
      "companyPan",
      "bankName",
      "bankBranch",
      "bankAccountNumber",
      "bankIfsc",
      "bankUpi",
    ] as const) {
      assert.equal(settings[key], "", key);
    }
  });
});
