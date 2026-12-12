import { describe, expect, test } from "bun:test";
import { describeUpdateFailure, UpdateFailure } from "../src/mod/features/updates/errors";

describe("Localized update failures", () => {
  test("distinguishes offline from a reachable-but-failing connection", () => {
    const e = new UpdateFailure("network");
    expect(describeUpdateFailure(e, "check", true).message).toContain("Нет подключения");
    expect(describeUpdateFailure(e, "check", false).message).toContain("Не удалось связаться");
  });
  test("classifies a timeout and temporary server status", () => {
    expect(describeUpdateFailure(new DOMException("ignored", "AbortError"), "check", false).message).toContain("время ожидания");
    for (const status of [429, 503]) {
      const result = describeUpdateFailure(new UpdateFailure("http", status), "check", false);
      expect(result.message).toContain("временно недоступен");
      expect(result.diagnostic).toEqual({ phase: "check", kind: "http", httpStatus: status });
    }
  });
  test("uses a localized fallback for arbitrary upstream diagnostics", () => {
    const result = describeUpdateFailure(new Error("Failed to fetch https://example.test/?secret=fixture"), "check", false);
    expect(result.message).toContain("Не удалось проверить обновления");
    expect(JSON.stringify(result)).not.toContain("fixture");
    expect(JSON.stringify(result)).not.toContain("Failed to fetch");
  });
  test("preserves phase distinctions without exposing the IPC detail", () => {
    expect(describeUpdateFailure(new Error("path"), "download", false).message).toContain("скачать");
    expect(describeUpdateFailure(new Error("path"), "install", true).message).toContain("запустить");
    expect(describeUpdateFailure(new UpdateFailure("invalid-release"), "check", false).message).toContain("подходящего установщика");
  });
});
