import "server-only";
import { env } from "@/env";
import { mockProvider } from "./mock-provider";
import { sonioxProvider } from "./soniox-files";
import type { TranscriptionProvider } from "./types";

/** The scripted mock with `AI_MOCK=true`, whatever key is set. */
export const transcriptionProvider = (): TranscriptionProvider =>
  env.AI_MOCK ? mockProvider : sonioxProvider;
