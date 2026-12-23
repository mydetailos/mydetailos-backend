import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

// Set before env is parsed. The Resend call is stubbed, so nothing is sent.
process.env.NODE_ENV = "production";
process.env.SIGNUP_OTP_CHANNEL = "email";
process.env.RESEND_API_KEY = "re_test_key";

const { postPublicSignupSendOtp } = await import("../src/controllers/public.controller.js");
const { verifyAndConsumeSignupOtp, _resetOtpStateForTesting } = await import(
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

async function send(body: Record<string, unknown>) {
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
  await postPublicSignupSendOtp(
    { body, headers: {}, ip: "127.0.0.1", socket: {} } as never,
    res as never,
    (e: unknown) => {
      failure = e;
    }
  );
  if (failure) throw failure;
  return out;
}

describe("Signup OTP by email", () => {
  after(async () => {
    globalThis.fetch = realFetch;
    await prisma.$disconnect();
  });

  it("emails the code and accepts it only for that address", async () => {
    _resetOtpStateForTesting();
    sent = [];
    resendStatus = 200;
    const out = await send({ phone: "9000000101", email: "Otp-Test@example.com" });
    assert.equal(out.body.data.delivery, "email");
    assert.deepEqual(sent[0]!.to, ["otp-test@example.com"]);
    const code = sent[0]!.text.match(/\b\d{6}\b/)![0];

    assert.equal(verifyAndConsumeSignupOtp("9000000101", code, "other@example.com").status, "NOT_FOUND");
    assert.equal(verifyAndConsumeSignupOtp("9000000101", code).status, "NOT_FOUND");
    assert.equal(verifyAndConsumeSignupOtp("9000000101", code, "otp-test@example.com").status, "VALID");
  });

  it("requires an email address", async () => {
    _resetOtpStateForTesting();
    const out = await send({ phone: "9000000102" });
    assert.equal(out.status, 400);
    assert.equal(out.body.error.code, "EMAIL_REQUIRED");
  });

  it("reports a failed send", async () => {
    _resetOtpStateForTesting();
    resendStatus = 403;
    const out = await send({ phone: "9000000103", email: "otp-fail@example.com" });
    assert.equal(out.status, 503);
    assert.equal(out.body.error.code, "EMAIL_DELIVERY_FAILED");
  });
});
