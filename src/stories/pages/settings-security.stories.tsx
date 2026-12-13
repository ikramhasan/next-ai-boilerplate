import { SecurityView } from "@/components/settings/security-view";
import { SettingsShell, UserChip } from "@/components/settings/settings-shell";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  fail,
  later,
  succeed,
  worstCase,
} from "@/stories/pages/auth-story-helpers";

const TOTP_URI =
  "otpauth://totp/Next%20AI%20Boilerplate:ada%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Next%20AI%20Boilerplate&digits=6&period=30";
const BACKUP_CODES = [
  "k3x9q-7tz2m",
  "p8w4r-2nd6v",
  "h5c7j-9ma3e",
  "t2v8y-4qk7b",
  "m6n3d-8xw5f",
  "r9b2k-5jt8c",
  "e4f7g-1hp9s",
  "w3q6z-7cv2n",
  "y8d5a-3mr4k",
  "b7j2u-6le9x",
];

const CHROME_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

const handlers = {
  onChangePassword: fail(
    "This password appears in a known data breach. Choose a different one.",
    "password",
  ),
  twoFactor: {
    onEnable: () =>
      later({
        ok: true as const,
        totpURI: TOTP_URI,
        backupCodes: BACKUP_CODES,
      }),
    onVerify: succeed,
    onDisable: succeed,
    onRegenerateBackupCodes: () =>
      later({ ok: true as const, backupCodes: BACKUP_CODES }),
  },
  // Asks for the password first, like a session older than 10 minutes.
  onAddPasskey: fail("Confirm your password.", "reauth"),
  onDeletePasskey: succeed,
  onConfirmPassword: succeed,
  onRevokeSession: succeed,
  onRevokeOtherSessions: succeed,
};

function Frame({
  children,
  name,
  email,
}: {
  children: React.ReactNode;
  name: string;
  email: string;
}) {
  return (
    <SettingsShell
      activeHref="/settings/security"
      account={
        <div className="flex items-center gap-1">
          <UserChip name={name} email={email} image={null} />
          <Button variant="ghost" size="sm">
            Sign out
          </Button>
        </div>
      }
    >
      {children}
    </SettingsShell>
  );
}

function Default() {
  return (
    <Frame name="Ada Lovelace" email="ada@example.com">
      <SecurityView
        email="ada@example.com"
        twoFactorEnabled={false}
        passkeys={[]}
        sessions={[
          {
            id: "a",
            userAgent: CHROME_MAC,
            ipAddress: "203.0.113.24",
            lastActiveAt: new Date("2026-12-14T09:30:00Z"),
            current: true,
          },
        ]}
        {...handlers}
      />
    </Frame>
  );
}

function Protected() {
  return (
    <Frame name={worstCase.name} email={worstCase.email}>
      <SecurityView
        email={worstCase.email}
        twoFactorEnabled
        passkeys={[
          {
            id: "p1",
            name: "MacBook Pro Touch ID (work laptop, third floor, desk 42)",
            createdAt: new Date("2026-11-02T10:00:00Z"),
            deviceType: "multiDevice",
          },
          {
            id: "p2",
            name: null,
            createdAt: new Date("2026-12-01T10:00:00Z"),
            deviceType: "singleDevice",
          },
        ]}
        sessions={[
          {
            id: "a",
            userAgent: CHROME_MAC,
            ipAddress: "2001:0db8:85a3:0000:0000:8a2e:0370:7334",
            lastActiveAt: new Date("2026-12-14T09:30:00Z"),
            current: true,
          },
          {
            id: "b",
            userAgent: SAFARI_IPHONE,
            ipAddress: "198.51.100.7",
            lastActiveAt: new Date("2026-12-12T18:05:00Z"),
            current: false,
          },
          {
            id: "c",
            userAgent: null,
            ipAddress: null,
            lastActiveAt: new Date("2026-12-01T07:45:00Z"),
            current: false,
          },
        ]}
        {...handlers}
      />
    </Frame>
  );
}

export const stories: StoryFile = {
  description:
    "Security settings: password, two-factor setup (QR code and backup codes), passkeys behind a recent password check, and active sessions.",
  layout: "fullscreen",
  stories: [
    { name: "Default", render: Default },
    { name: "Two-factor on, worst case", render: Protected },
  ],
};
