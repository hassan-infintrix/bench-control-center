import { benchNameSchema, createSiteSchema, gitSourceSchema, siteNameSchema } from "@/lib/schemas";

describe("form schemas", () => {
  it("accepts valid and rejects invalid site names", () => {
    expect(siteNameSchema.safeParse("dev.localhost").success).toBe(true);
    for (const bad of ["", "a b", "../x", "-x", "a;b", "x..y"]) expect(siteNameSchema.safeParse(bad).success).toBe(false);
  });
  it("validates git sources", () => {
    for (const ok of ["erpnext", "https://github.com/frappe/hrms", "git@github.com:org/repo.git", "ssh://git@host/x/y.git"]) expect(gitSourceSchema.safeParse(ok).success).toBe(true);
    for (const bad of ["", "--upload-pack=x", "https://a b", "ftp://x/y", "file:///etc"]) expect(gitSourceSchema.safeParse(bad).success).toBe(false);
  });
  it("validates bench names", () => {
    expect(benchNameSchema.safeParse("frappe-bench").success).toBe(true);
    expect(benchNameSchema.safeParse("../evil").success).toBe(false);
  });
  it("requires matching admin passwords", () => {
    const base = { site_name: "a.localhost", db_type: "mariadb" as const, admin_password: "x", admin_password_confirm: "y" };
    const r = createSiteSchema.safeParse(base);
    expect(r.success).toBe(false);
    expect(createSiteSchema.safeParse({ ...base, admin_password_confirm: "x" }).success).toBe(true);
  });
});
