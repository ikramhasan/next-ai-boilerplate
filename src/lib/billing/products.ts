import "server-only";
import { getBackend } from "./backend";
import {
  autoPackProductProblems,
  packProductProblems,
  productProblems,
} from "./catalogue";
import { billingSource } from "./config";
import type { CreemProduct } from "./creem-schemas";
import { BillingCatalogueError } from "./errors";
import { PRODUCT_CACHE_MS } from "./limits";
import { autoExternalIdOfPack, externalIdOfPack, type PackId } from "./packs";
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
export function productIdFor(choice: PlanChoice): Promise<string> {
  return checkedProductId(externalIdOf(choice), (product) =>
    productProblems(product, choice),
  );
}

/** The same for a credit pack's product. */
export function packProductIdFor(pack: PackId): Promise<string> {
  return checkedProductId(externalIdOfPack(pack), (product) =>
    packProductProblems(product, pack),
  );
}

/** And for the product a pack is sold as for auto top-up. */
export function autoPackProductIdFor(pack: PackId): Promise<string> {
  return checkedProductId(autoExternalIdOfPack(pack), (product) =>
    autoPackProductProblems(product, pack),
  );
}

async function checkedProductId(
  externalId: string,
  problemsOf: (product: CreemProduct) => string[],
): Promise<string> {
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
  const problems = problemsOf(product);
  if (problems.length > 0) {
    throw new BillingCatalogueError(
      `Product "${externalId}" (${product.id}) does not match the code: ${problems.join("; ")}.`,
    );
  }
  cache.set(key, {
    productId: product.id,
    until: Date.now() + PRODUCT_CACHE_MS,
  });
  return product.id;
}
