import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { customerCredentialsTemplateVariables } from "../src/lib/customer-credentials-whatsapp.js";
import { env } from "../src/config/env.js";

describe("Customer Welcome WhatsApp Template & Parameters", () => {
  it("maps template variable 1 to customer name and 2 to business name", () => {
    const vars = customerCredentialsTemplateVariables({
      customerName: "Rahul Sharma",
      businessName: "My Detail OS",
    });

    assert.deepEqual(vars, {
      "1": "Rahul Sharma",
      "2": "My Detail OS",
    });
  });

  it("handles empty or whitespace names with safe fallbacks", () => {
    const vars = customerCredentialsTemplateVariables({
      customerName: "   ",
      businessName: "",
    });

    assert.deepEqual(vars, {
      "1": "there",
      "2": "My Detail OS",
    });
  });

  it("supports TWILIO_CUSTOMER_WELCOME_CONTENT_SID or fallback default HXbb23ba1d550c3c57e4d2d5339de7381d", () => {
    const validSids = [
      "HXbb23ba1d550c3c57e4d2d5339de7381d",
      "HX84fb82a394a7e69799ef3420c9827d68",
    ];
    const resolved =
      env.TWILIO_CUSTOMER_WELCOME_CONTENT_SID?.trim() ||
      env.TWILIO_CUSTOMER_PORTAL_TEMPLATE_SID?.trim() ||
      "HXbb23ba1d550c3c57e4d2d5339de7381d";

    assert.ok(validSids.includes(resolved), `Expected ${resolved} to be in ${validSids}`);
  });

  it("verifies all 5 pre-approved Twilio WhatsApp Content Template SIDs are configured", () => {
    const customerWelcomeSid =
      env.TWILIO_CUSTOMER_WELCOME_CONTENT_SID?.trim() || env.TWILIO_CUSTOMER_PORTAL_TEMPLATE_SID?.trim();
    assert.ok(
      customerWelcomeSid === "HXbb23ba1d550c3c57e4d2d5339de7381d" ||
        customerWelcomeSid === "HX84fb82a394a7e69799ef3420c9827d68"
    );
    assert.equal(
      env.TWILIO_AUTH_OTP_CONTENT_SID?.trim() || env.TWILIO_OTP_TEMPLATE_SID?.trim(),
      "HX30675f5e22a62a0894e9ee80a397e81a"
    );
    assert.equal(
      env.TWILIO_SERVICE_REMINDER_CONTENT_SID?.trim() || env.TWILIO_SERVICE_REMINDER_TEMPLATE_SID?.trim(),
      "HXd8cf20fdcb5badd5e482954213afa78f"
    );
    assert.equal(
      env.TWILIO_PAYMENT_PENDING_CONTENT_SID?.trim() || env.TWILIO_PAYMENT_PENDING_TEMPLATE_SID?.trim(),
      "HX1d70033a4bd7e7856f5304c0ea5963b0"
    );
    assert.equal(
      env.TWILIO_INSPECTION_REPORT_CONTENT_SID?.trim() || env.TWILIO_INSPECTION_TEMPLATE_SID?.trim(),
      "HX594ee70c444ae11d6336984d31f975eb"
    );
  });

  it("serializes contentVariables to JSON matching Twilio Content API expectations", () => {
    const vars = customerCredentialsTemplateVariables({
      customerName: "Amit Verma",
      businessName: "Prime Detailers",
    });

    const json = JSON.stringify(vars);
    assert.equal(json, JSON.stringify({ "1": "Amit Verma", "2": "Prime Detailers" }));
    const parsed = JSON.parse(json);
    assert.equal(parsed["1"], "Amit Verma");
    assert.equal(parsed["2"], "Prime Detailers");
  });

  it("never returns localhost for customer portal links when real Twilio or production is active", async () => {
    const { resolveCustomerPortalOrigin } = await import(
      "../src/modules/customers/customer-credentials-notify.service.js"
    );
    const origin = resolveCustomerPortalOrigin();
    assert.ok(!origin.includes("localhost"), `Expected non-localhost origin but got: ${origin}`);
    assert.ok(!origin.includes("127.0.0.1"), `Expected non-127.0.0.1 origin but got: ${origin}`);
    assert.equal(origin, "https://app.mydetailos.com");
  });
});

