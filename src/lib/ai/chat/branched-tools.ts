import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { chat, message } from "@/db/schema/chat";

/**
 * What these tools returned in the messages a branch was made with
 * (`branch-chat.ts`). Their `tool_call` rows stayed with the original chat,
 * so whatever asks "did this chat see it" asks here too. Written by the
 * server only.
 */
export async function branchedToolOutputs(
  context: { chatId: string; userId: string },
  toolNames: readonly string[],
): Promise<unknown[]> {
  const types = toolNames.map((name) => `tool-${name}`);
  const result = await db.execute<{ output: unknown }>(sql`
    select part -> 'output' as output
    from ${message} m
    join ${chat} c on c.id = m.chat_id
    cross join lateral jsonb_array_elements(m.parts) part
    where m.chat_id = ${context.chatId}
      and c.user_id = ${context.userId}
      and m.role = 'assistant'
      and m.metadata @> '{"branched": true}'::jsonb
      and part ->> 'state' = 'output-available'
      and part ->> 'type' = any(${sql.param(types)}::text[])
    order by m.created_at
  `);
  return result.rows.map((row) => row.output);
}
