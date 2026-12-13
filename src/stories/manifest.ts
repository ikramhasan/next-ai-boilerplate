/**
 * Every story file shown in /storyboard, in sidebar order. Server code reads
 * this list; it must never import story files (they use client hooks), so the
 * stories themselves are mapped in `registry.ts`, which only client components
 * import.
 *
 * To add a story file: create `src/stories/<components|pages>/<slug>.stories.tsx`
 * exporting `stories`, add an entry here, then map it in `registry.ts`.
 */
export const storyManifest = [
  { slug: "button", title: "Button", group: "Actions" },
  { slug: "button-group", title: "Button Group", group: "Actions" },
  { slug: "toggle", title: "Toggle", group: "Actions" },
  { slug: "toggle-group", title: "Toggle Group", group: "Actions" },
  { slug: "input", title: "Input", group: "Forms" },
  { slug: "textarea", title: "Textarea", group: "Forms" },
  { slug: "input-group", title: "Input Group", group: "Forms" },
  { slug: "input-otp", title: "Input OTP", group: "Forms" },
  { slug: "label", title: "Label", group: "Forms" },
  { slug: "field", title: "Field", group: "Forms" },
  { slug: "checkbox", title: "Checkbox", group: "Forms" },
  { slug: "radio-group", title: "Radio Group", group: "Forms" },
  { slug: "switch", title: "Switch", group: "Forms" },
  { slug: "slider", title: "Slider", group: "Forms" },
  { slug: "select", title: "Select", group: "Forms" },
  { slug: "native-select", title: "Native Select", group: "Forms" },
  { slug: "combobox", title: "Combobox", group: "Forms" },
  { slug: "calendar", title: "Calendar", group: "Forms" },
  { slug: "dialog", title: "Dialog", group: "Overlays" },
  { slug: "alert-dialog", title: "Alert Dialog", group: "Overlays" },
  { slug: "sheet", title: "Sheet", group: "Overlays" },
  { slug: "drawer", title: "Drawer", group: "Overlays" },
  { slug: "popover", title: "Popover", group: "Overlays" },
  { slug: "tooltip", title: "Tooltip", group: "Overlays" },
  { slug: "hover-card", title: "Hover Card", group: "Overlays" },
  { slug: "dropdown-menu", title: "Dropdown Menu", group: "Overlays" },
  { slug: "context-menu", title: "Context Menu", group: "Overlays" },
  { slug: "menubar", title: "Menubar", group: "Overlays" },
  { slug: "command", title: "Command", group: "Overlays" },
  { slug: "toast", title: "Toast", group: "Overlays" },
  { slug: "tabs", title: "Tabs", group: "Navigation" },
  { slug: "breadcrumb", title: "Breadcrumb", group: "Navigation" },
  { slug: "pagination", title: "Pagination", group: "Navigation" },
  { slug: "navigation-menu", title: "Navigation Menu", group: "Navigation" },
  { slug: "sidebar", title: "Sidebar", group: "Navigation" },
  { slug: "card", title: "Card", group: "Data display" },
  { slug: "avatar", title: "Avatar", group: "Data display" },
  { slug: "badge", title: "Badge", group: "Data display" },
  { slug: "kbd", title: "Kbd", group: "Data display" },
  { slug: "table", title: "Table", group: "Data display" },
  { slug: "item", title: "Item", group: "Data display" },
  { slug: "empty", title: "Empty", group: "Data display" },
  { slug: "accordion", title: "Accordion", group: "Data display" },
  { slug: "collapsible", title: "Collapsible", group: "Data display" },
  { slug: "carousel", title: "Carousel", group: "Data display" },
  { slug: "alert", title: "Alert", group: "Feedback" },
  { slug: "progress", title: "Progress", group: "Feedback" },
  { slug: "skeleton", title: "Skeleton", group: "Feedback" },
  { slug: "spinner", title: "Spinner", group: "Feedback" },
  { slug: "separator", title: "Separator", group: "Layout" },
  { slug: "scroll-area", title: "Scroll Area", group: "Layout" },
  { slug: "resizable", title: "Resizable", group: "Layout" },
  { slug: "attachment", title: "Attachment", group: "AI" },
  { slug: "bubble", title: "Bubble", group: "AI" },
  { slug: "message", title: "Message", group: "AI" },
  { slug: "message-scroller", title: "Message Scroller", group: "AI" },
  { slug: "code-block", title: "Code Block", group: "AI" },
  { slug: "marker", title: "Marker", group: "AI" },
  { slug: "questionnaire", title: "Questionnaire", group: "AI" },
  { slug: "trace", title: "Trace", group: "AI" },
  { slug: "sign-in", title: "Sign in", group: "Pages" },
] as const;

export type StorySlug = (typeof storyManifest)[number]["slug"];

export function findManifestEntry(slug: string) {
  return storyManifest.find((entry) => entry.slug === slug);
}
