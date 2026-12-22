import { z } from "zod";

/*
 * Parsers for every Composio response the app reads. Tolerant on purpose:
 * unknown keys are allowed and stripped, and only the fields we use are
 * required, so Composio adding a field never breaks us while a field we
 * depend on disappearing fails loudly here instead of deep in the UI.
 * Client-safe (pure).
 */

const stringList = z
  .array(z.string())
  .nullish()
  .transform((value) => value ?? []);

/** One toolkit of `GET /api/v3.1/toolkits`, flattened to what we keep. */
export const catalogueItemSchema = z
  .object({
    slug: z.string().min(1),
    name: z.string().min(1),
    auth_schemes: stringList,
    composio_managed_auth_schemes: stringList,
    no_auth: z
      .boolean()
      .nullish()
      .transform((value) => value ?? false),
    meta: z
      .object({
        description: z.string().nullish(),
        logo: z.string().nullish(),
        categories: z
          .array(z.object({ name: z.string() }))
          .nullish()
          .catch(null),
        tools_count: z.number().int().nonnegative().nullish().catch(null),
      })
      .nullish(),
  })
  .transform((item) => ({
    slug: item.slug,
    name: item.name.trim(),
    description: item.meta?.description?.trim() ?? "",
    logo: item.meta?.logo ?? null,
    categories: (item.meta?.categories ?? []).map((category) => category.name),
    toolsCount: item.meta?.tools_count ?? 0,
    authSchemes: item.auth_schemes,
    managedAuthSchemes: item.composio_managed_auth_schemes,
    noAuth: item.no_auth,
  }));
export type CatalogueItem = z.output<typeof catalogueItemSchema>;

/**
 * Every readable item in order, the first of each slug kept (pages can
 * overlap when the ranking shifts mid-fetch); unreadable items are
 * counted, not fatal.
 */
export function parseCatalogue(raw: readonly unknown[]): {
  items: CatalogueItem[];
  rejected: number;
} {
  const items: CatalogueItem[] = [];
  const seen = new Set<string>();
  let rejected = 0;
  for (const entry of raw) {
    const item = catalogueItemSchema.safeParse(entry);
    if (!item.success) {
      rejected++;
    } else if (!seen.has(item.data.slug)) {
      seen.add(item.data.slug);
      items.push(item.data);
    }
  }
  return { items, rejected };
}

/** A catalogue page; items are parsed one by one (`catalogueItemSchema`). */
export const cataloguePageSchema = z.object({
  items: z.array(z.unknown()),
  next_cursor: z.string().nullish(),
  total_items: z.number().nullish(),
});

/** `POST /api/v3.1/tool_router/session`. */
export const sessionCreatedSchema = z.object({
  session_id: z.string().min(1),
  tool_router_tools: stringList,
});

/** `POST /api/v3.1/tool_router/session/{id}/execute_meta`. */
export const executeMetaResponseSchema = z.object({
  result_type: z.enum(["completed", "failed", "blocked", "input_required"]),
  data: z.unknown(),
  // A string today; an object would not surprise anyone.
  error: z
    .union([z.string(), z.object({ message: z.string() }).loose()])
    .nullish()
    .transform((value) =>
      typeof value === "object" && value !== null ? value.message : value,
    ),
  log_id: z.string().nullish(),
});
export type ExecuteMetaResponse = z.output<typeof executeMetaResponseSchema>;

/** `data` of `COMPOSIO_MANAGE_CONNECTIONS`. */
export const manageConnectionsDataSchema = z.object({
  message: z.string().nullish(),
  results: z.record(
    z.string(),
    z.object({
      toolkit: z.string(),
      status: z.string(),
      redirect_url: z.string().nullish(),
      instruction: z.string().nullish(),
      error_message: z.string().nullish(),
      was_reinitiated: z.boolean().nullish(),
    }),
  ),
});

/** `data` of `COMPOSIO_SEARCH_TOOLS`. */
export const searchToolsDataSchema = z.object({
  results: z.array(
    z.object({
      use_case: z.string().nullish(),
      primary_tool_slugs: stringList,
      related_tool_slugs: stringList,
      toolkits: stringList,
    }),
  ),
  toolkit_connection_statuses: z
    .array(
      z.object({
        toolkit: z.string(),
        has_active_connection: z.boolean(),
        status_message: z.string().nullish(),
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
  tool_schemas: z
    .record(z.string(), z.unknown())
    .nullish()
    .transform((value) => value ?? {}),
  session: z.object({ id: z.string() }).nullish(),
});

/** `data` of `COMPOSIO_MULTI_EXECUTE_TOOL`. */
export const multiExecuteDataSchema = z.object({
  results: z.array(
    z.object({
      tool_slug: z.string().nullish(),
      response: z.unknown(),
      error: z.unknown(),
    }),
  ),
});

/** `POST /api/v3.1/tool_router/session/{id}/link`. */
export const linkCreatedSchema = z.object({
  redirect_url: z.url(),
  connected_account_id: z.string().nullish(),
});

/** A connected account of `GET /api/v3.1/connected_accounts`. */
export const connectedAccountSchema = z.object({
  id: z.string().min(1),
  user_id: z.string(),
  status: z.string(),
  toolkit: z.object({ slug: z.string() }),
  created_at: z.string(),
});
export type ConnectedAccount = z.output<typeof connectedAccountSchema>;

export const connectedAccountsPageSchema = z.object({
  items: z.array(connectedAccountSchema),
  next_cursor: z.string().nullish(),
});

/** `GET /api/v3.1/tools/{slug}`. */
export const toolMetadataSchema = z.object({
  slug: z.string().min(1),
  name: z.string(),
  tags: stringList,
  toolkit: z.object({ slug: z.string() }),
});

/** Composio's error envelope (`{ error: { message, slug, ... } }`). */
export const composioErrorBodySchema = z.object({
  error: z.object({
    message: z.string().nullish(),
    slug: z.string().nullish(),
  }),
});

/** One page of `POST /api/v3.1/logs/tool_execution`. */
export const executionLogPageSchema = z.object({
  logs: z.array(z.unknown()),
  next_cursor: z.string().nullish(),
});

/** An entry of that log: one execution of an app's action or a meta tool. */
export const executionLogSchema = z
  .object({
    id: z.string().min(1),
    timestamp: z.coerce.date(),
    type: z.string(),
    status: z.string(),
    metadata: z.object({ toolkit: z.object({ slug: z.string().min(1) }) }),
  })
  .transform((entry) => ({
    id: entry.id,
    at: entry.timestamp,
    type: entry.type,
    succeeded: entry.status === "success",
    toolkit: entry.metadata.toolkit.slug,
  }));

/** `POST /api/v3.1/project/usage/summary`. */
export const usageSummarySchema = z.object({
  entities: z.record(
    z.string(),
    z.object({ total_quantity: z.coerce.number().nonnegative() }),
  ),
});
