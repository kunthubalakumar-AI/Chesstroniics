import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { requireIdempotencyKey } from "../src/lib/idempotency";
import { ValidationError } from "../src/lib/errors";

function reqWithHeader(value: string | undefined): Request {
  return { header: (_name: string) => value } as unknown as Request;
}

describe("requireIdempotencyKey", () => {
  it("returns the header value when present and long enough", () => {
    expect(requireIdempotencyKey(reqWithHeader("a-valid-key-12345"))).toBe("a-valid-key-12345");
  });

  it("throws when the header is missing", () => {
    expect(() => requireIdempotencyKey(reqWithHeader(undefined))).toThrow(ValidationError);
  });

  it("throws when the header is too short", () => {
    expect(() => requireIdempotencyKey(reqWithHeader("short"))).toThrow(ValidationError);
  });
});
