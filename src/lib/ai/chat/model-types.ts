import type { CompatibleLanguageModel } from "@ai-sdk/workflow";

/*
 * Provider-level (LanguageModelV4) types, derived from the model interface
 * `@ai-sdk/workflow` exports, so the app needs no direct dependency on
 * `@ai-sdk/provider`.
 */

export type ModelCallOptions = Parameters<
  CompatibleLanguageModel["doStream"]
>[0];

export type ModelStreamResult = Awaited<
  ReturnType<CompatibleLanguageModel["doStream"]>
>;

export type ModelStreamPart =
  ModelStreamResult["stream"] extends ReadableStream<infer Part> ? Part : never;

export type ModelFinishPart = Extract<ModelStreamPart, { type: "finish" }>;
