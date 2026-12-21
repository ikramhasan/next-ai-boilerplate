"use client";

import { cn } from "cn";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import {
  ModelSelector,
  ModelSelectorDetail,
  ModelSelectorDetailContext,
  ModelSelectorDetailDescription,
  ModelSelectorDetailHeader,
  ModelSelectorDetailIcon,
  ModelSelectorDetailName,
  ModelSelectorDetailRating,
  ModelSelectorDetailStats,
  ModelSelectorDetailTitle,
  ModelSelectorEffort,
  ModelSelectorEffortEnds,
  ModelSelectorEffortHeader,
  ModelSelectorEffortLabel,
  type ModelSelectorEffortLevel,
  ModelSelectorEffortTrack,
  ModelSelectorEffortValue,
  ModelSelectorItem,
  ModelSelectorItemDetail,
  ModelSelectorItemIcon,
  ModelSelectorItemName,
  ModelSelectorList,
  ModelSelectorPopover,
  ModelSelectorTitle,
  ModelSelectorTrigger,
  ModelSelectorTriggerIcon,
  ModelSelectorTriggerName,
  ModelSelectorValue,
} from "@/components/ui/model-selector";
import { Spinner } from "@/components/ui/spinner";
import {
  type ChatModel,
  type Effort,
  isEffort,
  isModelId,
  MODEL_LIST,
  MODELS,
  type ModelFamily,
  type ModelId,
} from "@/lib/ai/models";
import {
  ConfirmBypassDialog,
  PERMISSION_ICONS,
  PermissionChoice,
  type PermissionControl,
} from "./permission-choice";

/*
 * The composer's model and effort picker: the app's models (from the model
 * registry) with their effort levels on the slider. Controlled; the chat
 * remembers the choice per conversation and as the default for new ones.
 *
 * With `permission`, the popover also holds the account's permission mode
 * under Effort (`PermissionChoice`). Picking Bypass closes the popover and
 * asks first; while it is on, the trigger is tinted as a caution with the
 * warning shield in place of the logo, and says so to screen readers.
 */

/** The levels that spend credits faster, marked in the slider. */
const EFFORT_TONES: Partial<Record<Effort, ModelSelectorEffortLevel["tone"]>> =
  {
    xhigh: "max",
    max: "ultra",
  };

type ModelsTranslator = ReturnType<typeof useTranslations<"chat.models">>;

function effortCopy(effort: Effort, t: ModelsTranslator) {
  const tone = EFFORT_TONES[effort];
  return {
    value: effort,
    label: t(`efforts.${effort}.label`),
    description: t(`efforts.${effort}.description`),
    ...(tone ? { tone } : {}),
  } satisfies ModelSelectorEffortLevel;
}

const RATINGS: Record<ModelFamily, { intelligence: number; speed: number }> = {
  fable: { intelligence: 5, speed: 2 },
  opus: { intelligence: 5, speed: 3 },
  sonnet: { intelligence: 4, speed: 4 },
  haiku: { intelligence: 3, speed: 5 },
};

function shortName(model: ChatModel): string {
  return model.name.replace(/^Claude /, "");
}

function contextLabel(tokens: number, t: ModelsTranslator): string {
  return tokens >= 1_000_000
    ? t("millions", { count: tokens / 1_000_000 })
    : t("thousands", { count: Math.round(tokens / 1000) });
}

/** Anthropic's mark, in its brand color (a logo, not a theme color). */
function ClaudeMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 256 257" fill="#d97757">
      <path d="m50.228 170.321 50.357-28.257.843-2.463-.843-1.361h-2.462l-8.426-.518-28.775-.778-24.952-1.037-24.175-1.296-6.092-1.297L0 125.796l.583-3.759 5.12-3.434 7.324.648 16.202 1.101 24.304 1.685 17.629 1.037 26.118 2.722h4.148l.583-1.685-1.426-1.037-1.101-1.037-25.147-17.045-27.22-18.017-14.258-10.37-7.713-5.25-3.888-4.925-1.685-10.758 7-7.713 9.397.649 2.398.648 9.527 7.323 20.35 15.75L94.817 91.9l3.889 3.24 1.555-1.102.195-.777-1.75-2.917-14.453-26.118-15.425-26.572-6.87-11.018-1.814-6.61c-.648-2.723-1.102-4.991-1.102-7.778l7.972-10.823L71.42 0l10.63 1.426 4.472 3.888 6.61 15.101 10.694 23.786 16.591 32.34 4.861 9.592 2.592 8.879.973 2.722h1.685v-1.556l1.36-18.211 2.528-22.36 2.463-28.776.843-8.1 4.018-9.722 7.971-5.25 6.222 2.981 5.12 7.324-.713 4.73-3.046 19.768-5.962 30.98-3.889 20.739h2.268l2.593-2.593 10.499-13.934 17.628-22.036 7.778-8.749 9.073-9.657 5.833-4.601h11.018l8.1 12.055-3.628 12.443-11.342 14.388-9.398 12.184-13.48 18.147-8.426 14.518.778 1.166 2.01-.194 30.46-6.481 16.462-2.982 19.637-3.37 8.88 4.148.971 4.213-3.5 8.62-20.998 5.184-24.628 4.926-36.682 8.685-.454.324.519.648 16.526 1.555 7.065.389h17.304l32.21 2.398 8.426 5.574 5.055 6.805-.843 5.184-12.962 6.611-17.498-4.148-40.83-9.721-14-3.5h-1.944v1.167l11.666 11.406 21.387 19.314 26.767 24.887 1.36 6.157-3.434 4.86-3.63-.518-23.526-17.693-9.073-7.972-20.545-17.304h-1.36v1.814l4.73 6.935 25.017 37.59 1.296 11.536-1.814 3.76-6.481 2.268-7.13-1.297-14.647-20.544-15.1-23.138-12.185-20.739-1.49.843-7.194 77.448-3.37 3.953-7.778 2.981-6.48-4.925-3.436-7.972 3.435-15.749 4.148-20.544 3.37-16.333 3.046-20.285 1.815-6.74-.13-.454-1.49.194-15.295 20.999-23.267 31.433-18.406 19.702-4.407 1.75-7.648-3.954.713-7.064 4.277-6.286 25.47-32.405 15.36-20.092 9.917-11.6-.065-1.686h-.583L44.07 198.125l-12.055 1.555-5.185-4.86.648-7.972 2.463-2.593 20.35-13.999z" />
    </svg>
  );
}

function effortLevels(model: ChatModel, t: ModelsTranslator) {
  return model.efforts.map((effort) => effortCopy(effort, t));
}

function ModelRow({ model }: { model: ChatModel }) {
  const t = useTranslations("chat.models");
  const rating = RATINGS[model.family];
  return (
    <ModelSelectorItem
      value={model.id}
      effortLevels={effortLevels(model, t)}
      defaultEffort={model.defaultEffort}
    >
      <ModelSelectorItemIcon>
        <ClaudeMark />
      </ModelSelectorItemIcon>
      <ModelSelectorItemName>{model.name}</ModelSelectorItemName>
      <ModelSelectorItemDetail>
        <ModelSelectorDetailHeader>
          <ModelSelectorDetailTitle>
            <ModelSelectorDetailIcon>
              <ClaudeMark />
            </ModelSelectorDetailIcon>
            <ModelSelectorDetailName>{model.name}</ModelSelectorDetailName>
          </ModelSelectorDetailTitle>
          <ModelSelectorDetailDescription>
            {t(`descriptions.${model.id}`)}
          </ModelSelectorDetailDescription>
        </ModelSelectorDetailHeader>
        <ModelSelectorDetailStats>
          <ModelSelectorDetailRating value={rating.intelligence}>
            {t("intelligence")}
          </ModelSelectorDetailRating>
          <ModelSelectorDetailRating value={rating.speed}>
            {t("speed")}
          </ModelSelectorDetailRating>
          <ModelSelectorDetailContext>
            {t.rich("contextWindow", {
              size: contextLabel(model.contextWindow, t),
              strong: (chunks) => <strong>{chunks}</strong>,
            })}
          </ModelSelectorDetailContext>
        </ModelSelectorDetailStats>
      </ModelSelectorItemDetail>
    </ModelSelectorItem>
  );
}

export function ModelPicker({
  model,
  effort,
  onChange,
  permission,
  disabled,
}: {
  model: ModelId;
  effort: Effort;
  onChange: (next: { model: ModelId; effort: Effort }) => void;
  /** The account's permission mode; without it the popover leaves it out. */
  permission?: PermissionControl;
  disabled?: boolean;
}) {
  const t = useTranslations("chat.models");
  const tPermissions = useTranslations("chat.permissions");
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const mode = permission?.mode ?? null;
  const bypass = mode === "bypass";
  const saving = permission?.saving ?? false;
  const CautionIcon = PERMISSION_ICONS.bypass;
  let triggerIcon = <ClaudeMark />;
  if (saving) {
    triggerIcon = <Spinner size="sm" />;
  } else if (bypass) {
    triggerIcon = <CautionIcon />;
  }
  return (
    <>
      <ModelSelector
        value={model}
        effort={effort}
        open={open}
        onOpenChange={setOpen}
        disabled={disabled}
        onValueChange={(next) => {
          if (isModelId(next)) {
            const config = MODELS[next];
            onChange({
              model: next,
              effort: config.efforts.includes(effort)
                ? effort
                : config.defaultEffort,
            });
          }
        }}
        onEffortChange={(next) => {
          if (isEffort(next)) {
            onChange({ model, effort: next });
          }
        }}
      >
        <ModelSelectorTrigger
          ref={triggerRef}
          size="sm"
          data-permission-mode={mode ?? undefined}
          aria-busy={saving || undefined}
          {...(bypass ? { "aria-label": tPermissions("bypassedTrigger") } : {})}
          className={cn(
            bypass &&
              "bg-warning-soft text-warning-soft-foreground hover:bg-warning-soft-hover active:bg-warning-soft-hover aria-expanded:bg-warning-soft-hover [&_[data-slot=model-selector-trigger-indicator]]:text-warning-soft-foreground",
          )}
        >
          <ModelSelectorValue>
            {(value) => {
              const current = isModelId(value) ? MODELS[value] : MODELS[model];
              return (
                <>
                  <ModelSelectorTriggerIcon>
                    {triggerIcon}
                  </ModelSelectorTriggerIcon>
                  <ModelSelectorTriggerName>
                    {shortName(current)}
                  </ModelSelectorTriggerName>
                </>
              );
            }}
          </ModelSelectorValue>
        </ModelSelectorTrigger>
        <ModelSelectorPopover>
          <ModelSelectorTitle>{t("title")}</ModelSelectorTitle>
          <ModelSelectorList>
            {MODEL_LIST.map((item) => (
              <ModelRow key={item.id} model={item} />
            ))}
          </ModelSelectorList>
          <ModelSelectorEffort>
            <ModelSelectorEffortHeader>
              <ModelSelectorEffortLabel>{t("effort")}</ModelSelectorEffortLabel>
              <ModelSelectorEffortValue />
            </ModelSelectorEffortHeader>
            <ModelSelectorEffortTrack />
            <ModelSelectorEffortEnds>
              <span>{t("faster")}</span>
              <span>{t("smarter")}</span>
            </ModelSelectorEffortEnds>
          </ModelSelectorEffort>
          {permission ? (
            <PermissionChoice
              {...permission}
              onRequestBypass={() => {
                setOpen(false);
                setConfirming(true);
              }}
            />
          ) : null}
          <ModelSelectorDetail />
        </ModelSelectorPopover>
      </ModelSelector>
      {permission ? (
        <ConfirmBypassDialog
          open={confirming}
          onOpenChange={setConfirming}
          onConfirm={() => permission.onChange("bypass")}
          finalFocus={triggerRef}
        />
      ) : null}
    </>
  );
}
