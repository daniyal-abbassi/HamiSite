import { expect, it } from "vitest";
import { customerFilter } from "@/lib/mcp/customers";

it("normalizes phone digits, matches email exactly and bounds the customer query", () => {
  expect(customerFilter({ query: "۰۹۱۲۰۰۰۰۱۰۲" }).where).toMatchObject({ phoneNumber: "+989120000102", role: { in: ["RETAIL", "WHOLESALE"] } });
  expect(customerFilter({ query: "CUSTOMER@example.com", id: 2 }).where).toMatchObject({ id: 2, email: { equals: "customer@example.com", mode: "insensitive" } });
  expect(customerFilter({ query: "نام فارسی" }).where.OR).toHaveLength(2);
  for (const input of [{ query: " " }, { query: "x".repeat(101) }, { page: 0 }, { pageSize: 101 }, { id: -1 }, { role: "ADMIN" }]) {
    expect(() => customerFilter(input)).toThrow();
  }
});
