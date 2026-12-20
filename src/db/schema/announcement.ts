import { sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import {
  ANNOUNCEMENT_TONES,
  type AnnouncementMessages,
} from "../../lib/announcements/types";
import { primaryId, timestamptz } from "../columns";
import { user } from "./auth";

/*
 * Announcements (`src/lib/announcements/`, AGENTS.md "Announcements").
 *
 * - `announcement`: one row per published announcement. At most one is
 *   live (`ended_at` null; a partial unique index holds it). Ending one
 *   sets `ended_at`; rows are kept as the history the audit log points at.
 * - `announcement_dismissal`: a user closed that announcement's banner. It
 *   follows the account to every device.
 */

export const announcement = pgTable(
  "announcement",
  {
    id: primaryId(),
    /** The line per language; the default language is required. */
    messages: jsonb().$type<AnnouncementMessages>().notNull(),
    /** `https:` or a path on this site (`normalizeAnnouncementLink`). */
    linkUrl: text(),
    tone: text({ enum: ANNOUNCEMENT_TONES }).notNull(),
    publishedAt: timestamptz().notNull().defaultNow(),
    publishedBy: uuid().references(() => user.id, { onDelete: "set null" }),
    /** Null: live. */
    endedAt: timestamptz(),
    endedBy: uuid().references(() => user.id, { onDelete: "set null" }),
  },
  (table) => [
    // Every live row indexes the same value, so a second one is refused.
    uniqueIndex("announcement_one_live_key")
      .on(sql`(${table.endedAt} is null)`)
      .where(sql`${table.endedAt} is null`),
    index("announcement_published_at_idx").on(table.publishedAt),
    check(
      "announcement_tone_check",
      sql`${table.tone} in (${sql.raw(ANNOUNCEMENT_TONES.map((value) => `'${value}'`).join(", "))})`,
    ),
  ],
);

export const announcementDismissal = pgTable(
  "announcement_dismissal",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    announcementId: uuid()
      .notNull()
      .references(() => announcement.id, { onDelete: "cascade" }),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("announcement_dismissal_user_id_announcement_id_key").on(
      table.userId,
      table.announcementId,
    ),
    index("announcement_dismissal_announcement_id_idx").on(
      table.announcementId,
    ),
  ],
);

export type Announcement = typeof announcement.$inferSelect;
