import { describe, expect, it } from "vitest";
import { franchiseScope, isGlobalViewer, assertFranchiseAccess } from "../src/lib/rbac";
import { ForbiddenError } from "../src/lib/errors";
import type { AuthenticatedUser } from "../src/modules/auth/types";

function user(roles: AuthenticatedUser["roles"], franchiseIds: string[] = []): AuthenticatedUser {
  return { id: "u1", email: "u1@test.com", fullName: "Test User", roles, franchiseIds, mfaEnabled: false };
}

describe("rbac", () => {
  it("treats finance/admin/auditor roles as global viewers", () => {
    expect(isGlobalViewer(user(["FINANCE_APPROVER"]))).toBe(true);
    expect(isGlobalViewer(user(["CORPORATE_ADMIN"]))).toBe(true);
    expect(isGlobalViewer(user(["AUDITOR"]))).toBe(true);
  });

  it("scopes franchise owners/managers to their assigned franchises only", () => {
    expect(isGlobalViewer(user(["FRANCHISE_OWNER"], ["f1"]))).toBe(false);
    expect(franchiseScope(user(["FRANCHISE_OWNER"], ["f1", "f2"]))).toEqual(["f1", "f2"]);
  });

  it("returns null scope (no restriction) for global viewers", () => {
    expect(franchiseScope(user(["CORPORATE_ADMIN"]))).toBeNull();
  });

  it("denies a franchise owner access to a franchise outside their assignment", () => {
    const u = user(["FRANCHISE_OWNER"], ["f1"]);
    expect(() => assertFranchiseAccess(u, "f2")).toThrow(ForbiddenError);
    expect(() => assertFranchiseAccess(u, "f1")).not.toThrow();
  });

  it("never denies a global-view role regardless of franchise", () => {
    const u = user(["AUDITOR"], []);
    expect(() => assertFranchiseAccess(u, "any-franchise-id")).not.toThrow();
  });
});
