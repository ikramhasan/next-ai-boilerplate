import { themeScript } from "@/lib/theme";

/** Render inside `<head>` of the root layout. */
export function ThemeScript() {
  return (
    <script
      // biome-ignore lint/security/noDangerouslySetInnerHtml: static, first-party script with no user input.
      dangerouslySetInnerHTML={{ __html: themeScript }}
    />
  );
}
