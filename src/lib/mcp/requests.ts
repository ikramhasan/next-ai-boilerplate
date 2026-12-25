import { z } from "zod";
import { messageKey } from "@/i18n/keys";
import { headerIssue } from "./headers";
import {
  MAX_MCP_CLIENT_FIELD_CHARS,
  MAX_MCP_HEADER_NAME_CHARS,
  MAX_MCP_HEADER_VALUE_CHARS,
  MAX_MCP_HEADERS,
  MAX_MCP_NAME_CHARS,
  MAX_MCP_TOOLS,
  MAX_MCP_URL_CHARS,
} from "./limits";
import { oneLine } from "./text";
import { MCP_AUTH_MODES } from "./types";
import { parseServerUrl } from "./url";

/*
 * What the browser may send about a user's servers. Pure: the form checks
 * with the same schemas, the server decides.
 */

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);

export const serverIdSchema = z.object({ id: z.uuid() });

const name = z
  .string()
  .max(MAX_MCP_NAME_CHARS * 4)
  .transform((value) => oneLine(value, MAX_MCP_NAME_CHARS) ?? "");

const clientField = z
  .string()
  .trim()
  .max(MAX_MCP_CLIENT_FIELD_CHARS)
  .transform((value) => value || null)
  .nullable();

const headers = z
  .array(
    z.object({
      name: z.string().trim().max(MAX_MCP_HEADER_NAME_CHARS),
      /** Null: the saved value stays. */
      value: z.string().max(MAX_MCP_HEADER_VALUE_CHARS).nullable(),
    }),
  )
  .max(MAX_MCP_HEADERS)
  .superRefine((entries, ctx) => {
    const seen = new Set<string>();
    for (const entry of entries) {
      const lower = entry.name.toLowerCase();
      const issue = headerIssue(entry.name, entry.value ?? "saved");
      if (issue || seen.has(lower)) {
        ctx.addIssue({
          code: "custom",
          message: messageKey(
            `connections.servers.errors.header.${issue ?? "twice"}`,
          ),
        });
        return;
      }
      seen.add(lower);
    }
  });

const settings = {
  headers,
  authMode: z.enum(MCP_AUTH_MODES),
  clientId: clientField,
  clientSecret: clientField,
};

const clientComplete = (value: { authMode: string; clientId: string | null }) =>
  value.authMode !== "client" || value.clientId !== null;
const clientMissing = {
  message: messageKey("connections.servers.errors.clientMissing"),
};

export const newServerSchema = z
  .object({
    /** Empty: named after its address. */
    name,
    url: z
      .string()
      .max(MAX_MCP_URL_CHARS)
      .transform((value, ctx) => {
        const url = parseServerUrl(value);
        if (!url) {
          ctx.addIssue({
            code: "custom",
            message: messageKey("connections.servers.errors.address"),
          });
          return z.NEVER;
        }
        return url.href;
      }),
    ...settings,
  })
  .refine(clientComplete, clientMissing);

export const changeServerSchema = z
  .object({
    id: z.uuid(),
    name: name.refine((value) => value !== "", {
      message: messageKey("connections.servers.errors.name"),
    }),
    ...settings,
  })
  .refine(clientComplete, clientMissing);

export const enableServerSchema = z.object({
  id: z.uuid(),
  enabled: z.boolean(),
});

export const allowToolSchema = z.object({
  id: z.uuid(),
  tool: z.string().min(1).max(200),
  allowed: z.boolean(),
  fingerprint: z.string().max(100),
});

/** Every tool on the page the user looks at, each as it was shown. */
export const allowAllToolsSchema = z.object({
  id: z.uuid(),
  allowed: z.boolean(),
  tools: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        fingerprint: z.string().max(100),
      }),
    )
    .min(1)
    .max(MAX_MCP_TOOLS),
});

export const allowNamedToolSchema = z.object({
  server: z.string().min(1).max(100),
  tool: z.string().min(1).max(200),
  fingerprint: z.string().max(100),
});

export const answerSchema = z.object({
  toolCallId: z.string().min(1).max(200),
  key: z.string().min(1).max(200),
  action: z.enum(["accept", "decline"]),
  content: z.record(z.string(), z.unknown()).default({}),
});

export const promptSchema = z.object({
  id: z.uuid(),
  prompt: z.string().min(1).max(200),
  arguments: z.record(z.string().max(200), z.string().max(10_000)),
});

export const completionSchema = promptSchema.extend({
  argument: z.string().min(1).max(200),
  value: z.string().max(500),
});
