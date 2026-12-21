// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  EmailChangeDialog,
  type EmailChangeHandlers,
} from "@/components/settings/email-change-dialog";
import { MESSAGES } from "@/i18n/messages";

// jsdom has no layout: input-otp asks what is under its field (to make room
// for password managers' badges).
beforeEach(() => {
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: () => null,
  });
});

const EMAIL = "ada@example.com";
const NEW_EMAIL = "ada.new@example.com";

const toCurrent = {
  ok: true as const,
  data: {
    kind: "code" as const,
    step: { stage: "current" as const, sentTo: EMAIL },
  },
};
const toNew = {
  ok: true as const,
  data: {
    kind: "code" as const,
    step: { stage: "new" as const, sentTo: NEW_EMAIL },
  },
};

function handlers(overrides: Partial<EmailChangeHandlers> = {}) {
  return {
    onStart: vi.fn(async () => toCurrent),
    onVerify: vi.fn(async () => toNew),
    onResend: vi.fn(async () => toCurrent),
    onCancel: vi.fn(),
    onChanged: vi.fn(),
    ...overrides,
  } satisfies EmailChangeHandlers;
}

function open(
  props: {
    hasPassword?: boolean;
    twoFactorEnabled?: boolean;
    handlers?: EmailChangeHandlers;
  } = {},
) {
  const onOpenChange = vi.fn();
  const given = props.handlers ?? handlers();
  render(
    <NextIntlClientProvider locale="en" messages={MESSAGES.en}>
      <EmailChangeDialog
        open
        onOpenChange={onOpenChange}
        email={EMAIL}
        hasPassword={props.hasPassword ?? true}
        twoFactorEnabled={props.twoFactorEnabled ?? false}
        handlers={given}
      />
    </NextIntlClientProvider>,
  );
  return { onOpenChange, handlers: given };
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const continueButton = () => screen.getByRole("button", { name: "Continue" });

/** Fill the first step and submit it. */
async function start() {
  type("New email", `  ${NEW_EMAIL} `);
  type("Password", "correct horse");
  fireEvent.click(continueButton());
  await screen.findByText(EMAIL, { selector: "strong" });
}

const enterCode = (code: string) =>
  fireEvent.change(screen.getByLabelText("Code"), {
    target: { value: code },
  });

describe("EmailChangeDialog", () => {
  it("asks for what the account can prove, and nothing more", () => {
    open({ hasPassword: false, twoFactorEnabled: false });
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.queryByLabelText("Authentication code")).toBeNull();
  });

  it("waits for every field before it can continue", () => {
    open({ twoFactorEnabled: true });
    expect(continueButton()).toBeDisabled();
    type("New email", NEW_EMAIL);
    type("Password", "correct horse");
    expect(continueButton()).toBeDisabled();
    type("Authentication code", "123456");
    expect(continueButton()).toBeEnabled();
  });

  it("sends the trimmed address and only the proofs asked for", async () => {
    const { handlers: given } = open();
    await start();
    expect(given.onStart).toHaveBeenCalledWith({
      newEmail: NEW_EMAIL,
      password: "correct horse",
      twoFactorCode: undefined,
    });
  });

  it("shows a refusal on the first step", async () => {
    open({
      handlers: handlers({
        onStart: vi.fn(async () => ({
          ok: false as const,
          status: 400 as const,
          error: "That password is not correct.",
        })),
      }),
    });
    type("New email", NEW_EMAIL);
    type("Password", "wrong");
    fireEvent.click(continueButton());
    expect(
      await screen.findByText("That password is not correct."),
    ).toBeInTheDocument();
  });

  it("moves from the current address to the new one, then finishes", async () => {
    const onVerify = vi
      .fn<EmailChangeHandlers["onVerify"]>()
      .mockResolvedValueOnce(toNew)
      .mockResolvedValueOnce({
        ok: true,
        data: { kind: "done", email: NEW_EMAIL },
      });
    const { onOpenChange, handlers: given } = open({
      handlers: handlers({ onVerify }),
    });
    await start();
    enterCode("123456");
    await screen.findByText(NEW_EMAIL, { selector: "strong" });
    expect(onVerify).toHaveBeenLastCalledWith("123456");
    enterCode("654321");
    await waitFor(() =>
      expect(given.onChanged).toHaveBeenCalledWith(NEW_EMAIL),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(given.onCancel).not.toHaveBeenCalled();
  });

  it("shows a wrong code and lets the next one in", async () => {
    open({
      handlers: handlers({
        onVerify: vi.fn(async () => ({
          ok: false as const,
          status: 400 as const,
          error: "That code isn't right.",
        })),
      }),
    });
    await start();
    enterCode("000000");
    expect(
      await screen.findByText("That code isn't right."),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Code")).toBeEnabled());
    expect(screen.getByLabelText("Code")).toHaveValue("");
  });

  it("starts over with the address kept when the request ends", async () => {
    open({
      handlers: handlers({
        onVerify: vi.fn(async () => ({
          ok: true as const,
          data: {
            kind: "restart" as const,
            error: "Too many wrong codes. Start again.",
          },
        })),
      }),
    });
    await start();
    enterCode("000000");
    expect(
      await screen.findByText("Too many wrong codes. Start again."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("New email")).toHaveValue(NEW_EMAIL);
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });

  it("cancels the request in progress when closed", async () => {
    const { onOpenChange, handlers: given } = open();
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(given.onCancel).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("sends a new code on request", async () => {
    const { handlers: given } = open();
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Send a new code" }));
    await waitFor(() => expect(given.onResend).toHaveBeenCalledTimes(1));
  });
});
