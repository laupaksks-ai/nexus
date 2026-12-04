import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { can } from "@/lib/auth/permissions";
import { csvCell, toCsv } from "@/lib/csv";
import { safeNext } from "@/lib/safe-redirect";
import { chatRequestSchema, saleSchema, transactionSchema } from "@/lib/validation/schemas";
import { parseReference, verifyWebhookSignature } from "@/server/billing/mercadopago";

describe("csv", () => {
  it("neutralizes spreadsheet formulas (CSV injection)", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell("+54 11 1234")).toBe("'+54 11 1234");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("-1+2")).toBe("'-1+2");
  });
  it("keeps negative numbers numeric and uses decimal comma", () => {
    expect(csvCell(-1500.5)).toBe("-1500,5");
    expect(csvCell(null)).toBe("");
  });
  it("quotes separators and newlines, adds BOM", () => {
    expect(csvCell("a;b")).toBe('"a;b"');
    expect(csvCell("línea\n2")).toBe('"línea\n2"');
    const out = toCsv(["A", "B"], [[1, "x"]]);
    expect(out.startsWith("﻿A;B\r\n1;x")).toBe(true);
  });
});

describe("mercado pago webhook signature", () => {
  const secret = "test-secret";
  const now = 1_765_000_000_000;
  const ts = String(now / 1000);
  const sign = (manifest: string) => createHmac("sha256", secret).update(manifest).digest("hex");

  it("accepts a valid signature", () => {
    const v1 = sign(`id:abc123;request-id:req-1;ts:${ts};`);
    expect(verifyWebhookSignature({ signature: `ts=${ts},v1=${v1}`, requestId: "req-1", dataId: "ABC123", secret, now })).toBe(true);
  });
  it("rejects tampered data id, wrong secret, missing header and stale timestamps", () => {
    const v1 = sign(`id:abc123;request-id:req-1;ts:${ts};`);
    expect(verifyWebhookSignature({ signature: `ts=${ts},v1=${v1}`, requestId: "req-1", dataId: "zzz", secret, now })).toBe(false);
    expect(verifyWebhookSignature({ signature: `ts=${ts},v1=${v1}`, requestId: "req-1", dataId: "abc123", secret: "other", now })).toBe(false);
    expect(verifyWebhookSignature({ signature: null, requestId: "req-1", dataId: "abc123", secret, now })).toBe(false);
    expect(verifyWebhookSignature({ signature: `ts=${ts},v1=${v1}`, requestId: "req-1", dataId: "abc123", secret, now: now + 60 * 60 * 1000 })).toBe(false);
    expect(verifyWebhookSignature({ signature: `ts=${ts},v1=nothex`, requestId: "req-1", dataId: "abc123", secret, now })).toBe(false);
  });
  it("only accepts self-service plans in the external reference", () => {
    const org = "0b3a6f5e-1d2c-4b8a-9e7f-123456789abc";
    expect(parseReference(`${org}:pro`)).toEqual({ orgId: org, plan: "pro" });
    expect(parseReference(`${org}:enterprise`)).toBeNull();
    expect(parseReference(`${org}:pro;drop`)).toBeNull();
    expect(parseReference(null)).toBeNull();
  });
});

describe("permissions", () => {
  it("matches the role matrix", () => {
    expect(can("employee", "sales:create")).toBe(true);
    expect(can("employee", "sales:void")).toBe(false);
    expect(can("employee", "products:manage")).toBe(false);
    expect(can("admin", "members:invite")).toBe(true);
    expect(can("admin", "billing:manage")).toBe(false);
    expect(can("admin", "organization:delete")).toBe(false);
    expect(can("owner", "billing:manage")).toBe(true);
    expect(can(null, "business:read")).toBe(false);
  });
});

describe("safe redirects", () => {
  it("blocks open redirects", () => {
    expect(safeNext("/finance?x=1")).toBe("/finance?x=1");
    expect(safeNext("https://evil.com")).toBe("/dashboard");
    expect(safeNext("//evil.com")).toBe("/dashboard");
    expect(safeNext("/\\evil.com")).toBe("/dashboard");
    expect(safeNext(undefined)).toBe("/dashboard");
  });
});

describe("validation schemas", () => {
  it("rejects non-positive and malformed amounts", () => {
    expect(transactionSchema.safeParse({ type: "income", amount: "0", occurred_on: "2026-12-01" }).success).toBe(false);
    expect(transactionSchema.safeParse({ type: "income", amount: "abc", occurred_on: "2026-12-01" }).success).toBe(false);
    expect(transactionSchema.safeParse({ type: "gift", amount: "10", occurred_on: "2026-12-01" }).success).toBe(false);
    const ok = transactionSchema.parse({ type: "expense", amount: "10.555", occurred_on: "2026-12-01", category_id: "" });
    expect(ok.amount).toBe(10.56);
    expect(ok.category_id).toBeNull();
  });
  it("requires at least one sale item with a valid product id", () => {
    expect(saleSchema.safeParse({ sale_date: "2026-12-01", items: [] }).success).toBe(false);
    expect(saleSchema.safeParse({ sale_date: "2026-12-01", items: [{ product_id: "nope", quantity: 1 }] }).success).toBe(false);
  });
  it("limits AI prompt size", () => {
    const msg = (text: string) => ({ message: { id: "m1", role: "user", parts: [{ type: "text", text }] } });
    expect(chatRequestSchema.safeParse(msg("hola")).success).toBe(true);
    expect(chatRequestSchema.safeParse(msg("x".repeat(4001))).success).toBe(false);
    expect(chatRequestSchema.safeParse({ message: { id: "m1", role: "assistant", parts: [{ type: "text", text: "x" }] } }).success).toBe(false);
  });
});
