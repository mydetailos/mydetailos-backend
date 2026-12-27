import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

// Set before env is parsed. The Resend call is stubbed, and Twilio is left unconfigured,
// so nothing is sent.
process.env.NODE_ENV = "production";
process.env.RESEND_API_KEY = "re_test_key";
process.env.TWILIO_ACCOUNT_SID = "";
process.env.TWILIO_FROM_NUMBER = "";
process.env.TWILIO_WHATSAPP_FROM = "";

const { sendLoginOtp, verifyLoginOtp } = await import("../src/modules/auth/auth.controller.js");
const { postCustomerSendOtp, postCustomerLogin } = await import(
  "../src/modules/customers/customer-auth.controller.js"
);
const { _resetOtpStateForTesting, issueLoginOtp } = await import(
  "../src/modules/auth/login-otp.service.js"
);
const { prisma } = await import("../src/lib/prisma.js");

const realFetch = globalThis.fetch;
let sent: { to: string[]; text: string }[] = [];
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  sent.push(JSON.parse(String(init?.body)));
  return new Response(JSON.stringify({ id: "x" }), { status: 200 });
}) as typeof fetch;

async function call(handler: typeof sendLoginOtp, body: Record<string, unknown>) {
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
  await handler({ body, headers: {}, ip: "127.0.0.1", socket: {} } as never, res as never, (e: unknown) => {
    failure = e;
  });
  if (failure) throw failure;
  return out;
}

describe("Login OTP by WhatsApp or email", () => {
  after(async () => {
    globalThis.fetch = realFetch;
    await prisma.$disconnect();
  });

  it("emails a staff login code and signs in with it", async (t) => {
    const user = await prisma.user.findFirst({
      where: { isActive: true, role: { not: "PLATFORM_OWNER" }, organization: { isActive: true } },
      select: { email: true },
    });
    if (!user) return t.skip("no staff user in the local database");
    _resetOtpStateForTesting();
    sent = [];

    const send = await call(sendLoginOtp, { email: user.email });
    assert.equal(send.status, 200);
    assert.equal(send.body.data.delivery, "email");
    assert.deepEqual(sent[0]!.to, [user.email.toLowerCase()]);
    const code = sent[0]!.text.match(/\b\d{6}\b/)![0];

    const wrong = await call(verifyLoginOtp, { email: user.email, code: "000000" });
    assert.equal(wrong.status, 401);

    const ok = await call(verifyLoginOtp, { email: user.email, code });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.data.accessToken);
  });

  it("blocks an immediate staff resend", async (t) => {
    const user = await prisma.user.findFirst({
      where: { isActive: true, role: { not: "PLATFORM_OWNER" }, organization: { isActive: true } },
      select: { email: true },
    });
    if (!user) return t.skip("no staff user in the local database");
    _resetOtpStateForTesting();
    sent = [];

    const first = await call(sendLoginOtp, { email: user.email });
    assert.equal(first.status, 200);
    const second = await call(sendLoginOtp, { email: user.email });
    assert.equal(second.status, 429);
    assert.equal(second.body.error.code, "COOLDOWN");
    assert.equal(sent.length, 1);
  });

  it("sends a mobile-number login code by WhatsApp, not email", async (t) => {
    const user = await prisma.user.findFirst({
      where: { isActive: true, role: { not: "PLATFORM_OWNER" }, organization: { isActive: true } },
      select: { email: true, phone: true },
    });
    if (!user) return t.skip("no staff user in the local database");
    const ten = user.phone.replace(/\D/g, "").slice(-10);
    _resetOtpStateForTesting();
    sent = [];

    const out = await call(sendLoginOtp, { phone: ten, email: user.email });
    // WhatsApp is unconfigured here, so the WhatsApp path reports it rather than emailing.
    assert.equal(out.status, 503);
    assert.equal(out.body.error.code, "OTP_NOT_CONFIGURED");
    assert.equal(sent.length, 0);

    const code = issueLoginOtp(ten, "127.0.0.1");
    const ok = await call(verifyLoginOtp, { phone: ten, code });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.data.accessToken);
  });

  it("does not accept an emailed code through the mobile number", async (t) => {
    const user = await prisma.user.findFirst({
      where: { isActive: true, role: { not: "PLATFORM_OWNER" }, organization: { isActive: true } },
      select: { email: true, phone: true },
    });
    if (!user) return t.skip("no staff user in the local database");
    const ten = user.phone.replace(/\D/g, "").slice(-10);
    _resetOtpStateForTesting();

    const code = issueLoginOtp(ten, "127.0.0.1", user.email);
    const byPhone = await call(verifyLoginOtp, { phone: ten, code });
    assert.equal(byPhone.status, 401);
  });

  it("emails the code when asked even if a mobile number is also sent", async (t) => {
    const user = await prisma.user.findFirst({
      where: { isActive: true, role: { not: "PLATFORM_OWNER" }, organization: { isActive: true } },
      select: { email: true, phone: true },
    });
    if (!user) return t.skip("no staff user in the local database");
    _resetOtpStateForTesting();
    sent = [];

    const out = await call(sendLoginOtp, {
      phone: user.phone.replace(/\D/g, "").slice(-10),
      email: user.email,
      channel: "email",
    });
    assert.equal(out.status, 200);
    assert.equal(out.body.data.delivery, "email");
    assert.equal(sent.length, 1);
  });

  it("does not send a staff code to an unknown email", async () => {
    _resetOtpStateForTesting();
    sent = [];
    const out = await call(sendLoginOtp, { email: "nobody-login-otp@example.com" });
    assert.equal(out.status, 404);
    assert.equal(sent.length, 0);
  });

  it("emails a customer login code and signs in with it", async (t) => {
    const customer = await prisma.customer.findFirst({
      where: {
        isInactive: false,
        email: { not: "" },
        NOT: { email: { endsWith: "@customers.placeholder" } },
        organization: { isActive: true },
      },
      select: { email: true, organizationId: true },
    });
    if (!customer) return t.skip("no customer with an email in the local database");
    _resetOtpStateForTesting();
    sent = [];

    const send = await call(postCustomerSendOtp as never, {
      email: customer.email,
      organizationId: customer.organizationId,
    });
    if (send.body?.data?.multipleWorkshops) return t.skip("email is used at more than one workshop");
    assert.equal(send.status, 200);
    assert.equal(send.body.data.delivery, "email");
    const code = sent[0]!.text.match(/\b\d{6}\b/)![0];

    const ok = await call(postCustomerLogin as never, {
      email: customer.email,
      otp: code,
      organizationId: customer.organizationId,
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.data.accessToken);
  });

  it("sends a customer mobile-number code by WhatsApp, not email", async (t) => {
    const customer = await prisma.customer.findFirst({
      where: { isInactive: false, organization: { isActive: true } },
      select: { phone: true, organizationId: true },
    });
    if (!customer) return t.skip("no customer in the local database");
    _resetOtpStateForTesting();
    sent = [];

    const out = await call(postCustomerSendOtp as never, {
      phone: customer.phone.replace(/\D/g, "").slice(-10),
      organizationId: customer.organizationId,
    });
    assert.notEqual(out.body?.data?.delivery, "email");
    assert.notEqual(out.body?.error?.code, "EMAIL_REQUIRED");
    assert.equal(sent.length, 0);
  });

  it("tells a customer with no saved email to use a password", async () => {
    _resetOtpStateForTesting();
    sent = [];
    const out = await call(postCustomerSendOtp as never, { email: "nobody-customer@example.com" });
    assert.equal(out.status, 404);
    assert.match(out.body.error.message, /password/);
    assert.equal(sent.length, 0);
  });
});
