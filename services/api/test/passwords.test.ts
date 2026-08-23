import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/modules/auth/passwords";

describe("password hashing", () => {
  it("round-trips a correct password", async () => {
    const hash = await hashPassword("Correct!Horse9");
    expect(await verifyPassword("Correct!Horse9", hash)).toBe(true);
  });

  it("rejects an incorrect password", async () => {
    const hash = await hashPassword("Correct!Horse9");
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("produces a different hash each time (random salt)", async () => {
    const hash1 = await hashPassword("same-password");
    const hash2 = await hashPassword("same-password");
    expect(hash1).not.toEqual(hash2);
  });
});
