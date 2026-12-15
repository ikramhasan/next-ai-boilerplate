import { SettingsShell } from "@/components/settings/settings-shell";

/*
 * Settings inside the app shell (`../layout.tsx` has the sidebar and the
 * account menu). Each page reads the user inside its own <Suspense>.
 */
export default function SettingsLayout({
  children,
}: LayoutProps<"/[locale]/settings">) {
  return <SettingsShell>{children}</SettingsShell>;
}
