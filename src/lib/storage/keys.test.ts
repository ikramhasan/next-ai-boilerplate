import { describe, expect, it } from "vitest";
import {
  attachmentsPrefix,
  avatarsPrefix,
  newAttachmentKey,
  newAvatarKey,
  storedStorageKey,
} from "@/lib/storage/keys";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

describe("storage keys", () => {
  it("builds unique keys under the user's prefix", () => {
    const first = newAttachmentKey("user_1");
    expect(first).toMatch(new RegExp(`^attachments/user_1/${UUID}$`));
    expect(first.startsWith(attachmentsPrefix("user_1"))).toBe(true);
    expect(newAttachmentKey("user_1")).not.toBe(first);
    expect(newAvatarKey("u-2")).toMatch(new RegExp(`^avatars/u-2/${UUID}$`));
    expect(avatarsPrefix("u-2")).toBe("avatars/u-2/");
  });

  it.each(["", "../other", "a/b", "user 1", "ü", "x".repeat(129)])(
    "rejects the unsafe user id %j",
    (userId) => {
      expect(() => newAttachmentKey(userId)).toThrow();
      expect(() => attachmentsPrefix(userId)).toThrow();
    },
  );

  it("accepts a stored key it built", () => {
    const key = newAvatarKey("user_1");
    expect(storedStorageKey(key)).toBe(key);
  });

  it.each([
    "attachments/user_1/not-a-uuid",
    "attachments/user_1/",
    "secrets/user_1/0190a3f2-7c1e-7d4a-9b2c-1a2b3c4d5e6f",
    "attachments/../0190a3f2-7c1e-7d4a-9b2c-1a2b3c4d5e6f",
    "attachments/user_1/0190a3f2-7c1e-7d4a-9b2c-1a2b3c4d5e6f/extra",
  ])("rejects the stored value %j", (value) => {
    expect(() => storedStorageKey(value)).toThrow();
  });
});
