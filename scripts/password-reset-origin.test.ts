import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolvePasswordResetOrigin } from "../src/modules/auth/password-reset-origin.js";

const LOCAL = "http://localhost:3000,http://localhost:3001,http://localhost:3003";

describe("resolvePasswordResetOrigin", () => {
  it("uses the live workshop app in production when FRONTEND_ORIGIN only lists localhost", () => {
    assert.equal(
      resolvePasswordResetOrigin({ frontendOrigin: LOCAL, isProduction: true }),
      "https://app.mydetailos.com"
    );
  });

  it("prefers the workshop app over the marketing site", () => {
    assert.equal(
      resolvePasswordResetOrigin({
        frontendOrigin: "https://www.mydetailos.com, https://app.mydetailos.com/",
        isProduction: true,
      }),
      "https://app.mydetailos.com"
    );
  });

  it("keeps the first local origin in development", () => {
    assert.equal(
      resolvePasswordResetOrigin({ frontendOrigin: LOCAL, isProduction: false }),
      "http://localhost:3000"
    );
  });

  it("honours an explicit workshop origin but ignores localhost in production", () => {
    assert.equal(
      resolvePasswordResetOrigin({
        frontendOrigin: LOCAL,
        workshopAppOrigin: "https://staging.example.com/",
        isProduction: true,
      }),
      "https://staging.example.com"
    );
    assert.equal(
      resolvePasswordResetOrigin({
        frontendOrigin: LOCAL,
        workshopAppOrigin: "http://localhost:3000",
        isProduction: true,
      }),
      "https://app.mydetailos.com"
    );
  });
});
