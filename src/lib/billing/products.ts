import "server-only";
import { getBackend } from "./backend";
import { productProblems } from "./catalogue";
import { billingSource } from "./config";
import { BillingCatalogueError } from "./errors";
import { PRODUCT_CACHE_MS } from "./limits";
import { externalIdOf, type PlanChoice } from "./plans";

/*
 * Which product at the provider a plan is sold on. Found by `external_id`
 * (so no product id lives in the environment and the same code serves the
 * test store, the live store and the mock) and checked against the plan in
 * the code before it is used: a product that is missing, archived or at
 * another price is never sold on.
 *
 * The id is remembered per process for a few minutes. It is not user data
 * and not a setting an admin changes; a product archived meanwhile fails at
 * the provider when the checkout is made.
 */

const cache = new Map<string, { productId: string; until: number }>();

/** Throws `BillingCatalogueError` when the store has no usable product. */
export async function productIdFor(choice: PlanChoice): Promise<string> {
  const externalId = externalIdOf(choice);
  const key = `${billingSource()}:${externalId}`;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) {
    return hit.productId;
  }
  const product = await getBackend().findProduct(externalId);
  if (!product) {
    throw new BillingCatalogueError(
      `The store has no product with external id "${externalId}" (run pnpm billing:provision).`,
    );
  }
  const problems = productProblems(product, choice);
  if (problems.length > 0) {
    throw new BillingCatalogueError(
      `Product "${externalId}" (${product.id}) does not match the plan: ${problems.join("; ")}.`,
    );
  }
  cache.set(key, {
    productId: product.id,
    until: Date.now() + PRODUCT_CACHE_MS,
  });
  return product.id;
}
