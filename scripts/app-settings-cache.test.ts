import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  brandingCache,
  gstStatusCache,
  invalidateAppSettingsCaches,
} from "../src/lib/app-settings-cache.js";

describe("appSettings caches", () => {
  it("clears only the saved organization's cached settings", () => {
    brandingCache.set("org-a", { businessAddress: "" });
    brandingCache.set("org-b", { businessAddress: "Other" });
    gstStatusCache.set("org-a", "NOT_REGISTERED");

    invalidateAppSettingsCaches("org-a");

    assert.equal(brandingCache.get("org-a"), undefined);
    assert.equal(gstStatusCache.get("org-a"), undefined);
    assert.deepEqual(brandingCache.get("org-b"), { businessAddress: "Other" });
  });

  it("does not cache a load that overlapped a save", async () => {
    await brandingCache.getOrLoad("org-c", async () => {
      invalidateAppSettingsCaches("org-c");
      return { businessAddress: "" };
    });
    assert.equal(brandingCache.get("org-c"), undefined);
  });
});
