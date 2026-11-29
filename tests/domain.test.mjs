import assert from "node:assert/strict";
import test from "node:test";
import { monthBounds, parseSchedule, safeHttpUrl } from "../lib/domain.ts";

test("accepts HTTP(S) product links and rejects executable URLs or credentials", () => {
  assert.equal(
    safeHttpUrl("https://example.com/item"),
    "https://example.com/item",
  );
  for (const value of [
    "javascript:alert(1)",
    "file:///tmp/demo",
    "https://user:pass@example.com",
    "/item",
  ]) {
    assert.equal(safeHttpUrl(value), null);
  }
});

test("converts Brasília scheduling times and rejects nonexistent dates", () => {
  assert.equal(
    parseSchedule("2028-02-29T23:59")?.toISOString(),
    "2028-03-01T02:59:00.000Z",
  );
  assert.equal(parseSchedule("2027-02-29T15:30"), null);
  assert.equal(parseSchedule("2027-06-01T24:00"), null);
  assert.equal(parseSchedule("2027-06-01T12:00Z"), null);
});

test("calendar handles leap days, year boundaries and the São Paulo date", () => {
  assert.equal(monthBounds("2028-02").days, 29);
  assert.equal(monthBounds("2027-12").next, "2028-01");
  assert.equal(monthBounds("2024-01").offset, 0);
  assert.equal(
    monthBounds("invalid", new Date("2027-01-01T01:00:00Z")).month,
    "2026-12",
  );
});
