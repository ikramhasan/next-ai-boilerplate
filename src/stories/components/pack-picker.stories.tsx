import { useState } from "react";
import { PackPicker } from "@/components/billing/pack-picker";
import type { StoryFile } from "@/components/storyboard/types";
import type { PackId } from "@/lib/billing/packs";

/*
 * The credit packs a subscriber can top up with: three cards side by side,
 * stacked on a phone. Buying one spins its button and holds the others,
 * as it does while the browser leaves for the checkout.
 */

function Interactive() {
  const [busy, setBusy] = useState<PackId | null>(null);
  return (
    <div className="max-w-2xl">
      <PackPicker
        busy={busy}
        onBuy={(pack) => {
          setBusy(pack);
          setTimeout(() => setBusy(null), 1500);
        }}
      />
    </div>
  );
}

export const stories: StoryFile = {
  description: "Credit packs on the billing page: credits, price, one button.",
  stories: [
    { name: "Default", render: () => <Interactive /> },
    {
      name: "Buying",
      render: () => (
        <div className="max-w-2xl">
          <PackPicker busy="credits-5000" onBuy={() => undefined} />
        </div>
      ),
    },
    {
      name: "Narrow",
      render: () => (
        <div className="max-w-xs">
          <PackPicker busy={null} onBuy={() => undefined} />
        </div>
      ),
    },
  ],
};
