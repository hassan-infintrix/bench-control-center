import { z } from "zod";

export const siteNameSchema = z.string().trim().min(1, "Site name is required")
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/, "Use letters, digits, dots, hyphens and underscores (e.g. mysite.localhost)")
  .refine((v) => !v.includes(".."), "Must not contain '..'");

export const benchNameSchema = z.string().trim().min(1, "Bench name is required")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "Letters, digits, dots, hyphens, underscores; must start with a letter or digit")
  .refine((v) => !v.includes(".."), "Must not contain '..'");

export const absPathSchema = z.string().trim().min(1, "Path is required")
  .refine((v) => v.startsWith("/") || /^[A-Za-z]:[\\/]/.test(v) || v.startsWith("~"), "Enter an absolute path");

export const branchSchema = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._/+-]*$/, "Invalid branch or tag name").refine((v) => !v.includes(".."), "Invalid branch or tag name");

export const gitSourceSchema = z.string().trim().min(1, "Repository URL is required").superRefine((v, ctx) => {
  const bad = (m: string) => ctx.addIssue({ code: "custom", message: m });
  if (/\s/.test(v)) return bad("Must not contain spaces");
  if (v.startsWith("-")) return bad("Must not start with '-'");
  if (v.includes("://")) { if (!/^(https?|ssh|git):\/\/[^/\s]+(\/.*)?$/.test(v)) bad("Use an https://, ssh:// or git:// URL"); return; }
  if (/^[\w.-]+@[\w.-]+:[\w./~-]+$/.test(v)) return;
  if (/^[a-z][a-z0-9_]*$/.test(v)) return; // bare Frappe app name
  bad("Use an https/ssh URL, git@host:owner/repo, or a Frappe app name such as erpnext");
});

export const appNameSchema = z.string().regex(/^[a-z][a-z0-9_]*$/);

export const createSiteSchema = z.object({
  site_name: siteNameSchema,
  db_type: z.enum(["mariadb", "postgres", "sqlite"]),
  db_name: z.string().regex(/^[A-Za-z0-9_]{1,64}$/, "Letters, digits, underscores (max 64)").optional().or(z.literal("")),
  db_host: z.string().regex(/^[A-Za-z0-9.:-]+$/, "Invalid host").optional().or(z.literal("")),
  db_port: z.coerce.number().int().min(1).max(65535).optional().or(z.literal("")),
  db_root_username: z.string().optional(),
  db_root_password: z.string().optional(),
  admin_password: z.string().min(1, "Administrator password is required"),
  admin_password_confirm: z.string(),
}).refine((d) => d.admin_password === d.admin_password_confirm, { path: ["admin_password_confirm"], message: "Passwords do not match" });

export function firstError(r: { success: boolean; error?: z.ZodError }, path: string): string | null {
  if (r.success || !r.error) return null;
  return r.error.issues.find((i) => i.path[0] === path)?.message ?? null;
}
