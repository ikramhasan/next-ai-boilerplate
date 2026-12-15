import type { MessageKeys, NestedKeyOf } from "next-intl";
import type { Messages } from "./messages";

/** Any message, by its full path: `"admin.errors.userMissing"`. */
export type MessageKey = MessageKeys<Messages, NestedKeyOf<Messages>>;

/**
 * A message key where the code only stores text to be translated later:
 * zod messages and `ActionError`s in server actions (`runAction` translates
 * them into the requester's language). Checked against the messages, so a
 * typo does not compile.
 *
 *   z.string().min(1, messageKey("admin.errors.reasonRequired"))
 */
export function messageKey<Key extends MessageKey>(key: Key): Key {
  return key;
}
