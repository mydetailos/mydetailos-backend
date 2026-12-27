import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

// Set before env is parsed. The Resend call is stubbed, and Twilio is left unconfigured,
// so nothing is sent.
process.env.NODE_ENV = "production";
process.env.RESEND_API_KEY = "re_test_key";
process.env.TWILIO_ACCOUNT_SID = "";
process.env.TWILIO_FROM_NUMBER = "";
process.env.TWILIO_WHATSAPP_FROM = "";

const { postPublicSignupSendOtp, postPublicSignup } = await import(
  "../src/controllers/public.controller.js"
);
const { verifyAndConsumeSignupOtp, issueSignupOtp, _resetOtpStateForTesting } = await import(
  "../src/modules/auth/login-otp.service.js"
);
const { prisma } = await import("../src/lib/prisma.js");

const realFetch = globalThis.fetch;
let sent: { to: string[]; text: string }[] = [];
let resendStatus = 200;
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  sent.push(JSON.parse(String(init?.body)));
  return new Response(JSON.stringify(resendStatus === 200 ? { id: "x" } : { message: "nope" }), {
    status: resendStatus,
  });
}) as typeof fetch;

async function send(body: Record<string, unknown>, handler = postPublicSignupSendOtp) {
  const out: { status: number; body: any } = { status: 200, body: null };
  const res = {
    status(code: number) {
      out.status = code;
      return res;
    },
    json(payload: unknown) {
      out.body = payload;
      return res;
    },
  };
  let failure: unknown;
  await handler(
    { body, headers: {}, ip: "127.0.0.1", socket: {} } as never,
    res as never,
    (e: unknown) => {
      failure = e;
    }
  );
  if (failure) throw failure;
  return out;
}

describe("Signup OTP by WhatsApp or email", () => {
  after(async () => {
    globalThis.fetch = realFetch;
    await prisma.$disconnect();
  });

  it("sends the code by WhatsApp unless email is asked for", async () => {
    _resetOtpStateForTesting();
    sent = [];
    const out = await send({ phone: "9000000104", email: "otp-whatsapp@example.com" });
    // WhatsApp is unconfigured here, so the WhatsApp path reports it rather than emailing.
    assert.equal(out.status, 503);
    assert.equal(out.body.error.code, "OTP_NOT_CONFIGURED");
    assert.equal(sent.length, 0);
  });

  it("emails the code and accepts it only for that address", async () => {
    _resetOtpStateForTesting();
    sent = [];
    resendStatus = 200;
    const out = await send({ phone: "9000000101", email: "Otp-Test@example.com", channel: "email" });
    assert.equal(out.body.data.delivery, "email");
    assert.deepEqual(sent[0]!.to, ["otp-test@example.com"]);
    const code = sent[0]!.text.match(/\b\d{6}\b/)![0];

    assert.equal(verifyAndConsumeSignupOtp("9000000101", code, "other@example.com").status, "NOT_FOUND");
    assert.equal(verifyAndConsumeSignupOtp("9000000101", code).status, "NOT_FOUND");
    assert.equal(verifyAndConsumeSignupOtp("9000000101", code, "otp-test@example.com").status, "VALID");
  });

  it("requires an email address for an emailed code", async () => {
    _resetOtpStateForTesting();
    const out = await send({ phone: "9000000102", channel: "email" });
    assert.equal(out.status, 400);
    assert.equal(out.body.error.code, "EMAIL_REQUIRED");
  });

  it("asks an existing owner to log in instead of sending a code", async (t) => {
    const user = await prisma.user.findFirst({
      where: { isActive: true, organization: { isActive: true } },
      select: { email: true, phone: true },
    });
    if (!user) return t.skip("no user in the local database");
    const ten = user.phone.replace(/\D/g, "").slice(-10);
    _resetOtpStateForTesting();
    sent = [];

    // Both match: the email is reported.
    const both = await send({ phone: ten, email: user.email });
    assert.equal(both.body.error.code, "EMAIL_EXISTS");

    const byPhone = await send({ phone: ten, email: "not-registered@example.com" });
    assert.equal(byPhone.body.error.code, "PHONE_EXISTS");
    assert.equal(sent.length, 0);

    // Registered after the code was sent: account creation still refuses.
    const code = issueSignupOtp(ten, "127.0.0.1", "not-registered@example.com");
    const created = await send(
      {
        businessName: "Repeat Studio",
        ownerName: "Repeat Owner",
        email: "not-registered@example.com",
        phone: ten,
        password: "Repeat@Test1",
        otp: code,
      },
      postPublicSignup
    );
    assert.equal(created.status, 409);
    assert.equal(created.body.error.code, "PHONE_EXISTS");
  });

  it("reports a failed send", async () => {
    _resetOtpStateForTesting();
    resendStatus = 403;
    const out = await send({ phone: "9000000103", email: "otp-fail@example.com", channel: "email" });
    assert.equal(out.status, 503);
    assert.equal(out.body.error.code, "EMAIL_DELIVERY_FAILED");
  });
});
