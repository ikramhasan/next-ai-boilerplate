import type { StoryFile } from "@/components/storyboard/types";
import { stories as accordionStories } from "@/stories/components/accordion.stories";
import { stories as alertStories } from "@/stories/components/alert.stories";
import { stories as alertDialogStories } from "@/stories/components/alert-dialog.stories";
import { stories as attachmentStories } from "@/stories/components/attachment.stories";
import { stories as avatarStories } from "@/stories/components/avatar.stories";
import { stories as badgeStories } from "@/stories/components/badge.stories";
import { stories as breadcrumbStories } from "@/stories/components/breadcrumb.stories";
import { stories as bubbleStories } from "@/stories/components/bubble.stories";
import { stories as buttonStories } from "@/stories/components/button.stories";
import { stories as buttonGroupStories } from "@/stories/components/button-group.stories";
import { stories as calendarStories } from "@/stories/components/calendar.stories";
import { stories as cardStories } from "@/stories/components/card.stories";
import { stories as carouselStories } from "@/stories/components/carousel.stories";
import { stories as checkboxStories } from "@/stories/components/checkbox.stories";
import { stories as codeBlockStories } from "@/stories/components/code-block.stories";
import { stories as collapsibleStories } from "@/stories/components/collapsible.stories";
import { stories as comboboxStories } from "@/stories/components/combobox.stories";
import { stories as commandStories } from "@/stories/components/command.stories";
import { stories as contextMenuStories } from "@/stories/components/context-menu.stories";
import { stories as dialogStories } from "@/stories/components/dialog.stories";
import { stories as drawerStories } from "@/stories/components/drawer.stories";
import { stories as dropdownMenuStories } from "@/stories/components/dropdown-menu.stories";
import { stories as emptyStories } from "@/stories/components/empty.stories";
import { stories as fieldStories } from "@/stories/components/field.stories";
import { stories as hoverCardStories } from "@/stories/components/hover-card.stories";
import { stories as inputStories } from "@/stories/components/input.stories";
import { stories as inputGroupStories } from "@/stories/components/input-group.stories";
import { stories as inputOtpStories } from "@/stories/components/input-otp.stories";
import { stories as itemStories } from "@/stories/components/item.stories";
import { stories as kbdStories } from "@/stories/components/kbd.stories";
import { stories as labelStories } from "@/stories/components/label.stories";
import { stories as markerStories } from "@/stories/components/marker.stories";
import { stories as menubarStories } from "@/stories/components/menubar.stories";
import { stories as messageStories } from "@/stories/components/message.stories";
import { stories as messageScrollerStories } from "@/stories/components/message-scroller.stories";
import { stories as nativeSelectStories } from "@/stories/components/native-select.stories";
import { stories as navigationMenuStories } from "@/stories/components/navigation-menu.stories";
import { stories as paginationStories } from "@/stories/components/pagination.stories";
import { stories as popoverStories } from "@/stories/components/popover.stories";
import { stories as progressStories } from "@/stories/components/progress.stories";
import { stories as questionnaireStories } from "@/stories/components/questionnaire.stories";
import { stories as radioGroupStories } from "@/stories/components/radio-group.stories";
import { stories as resizableStories } from "@/stories/components/resizable.stories";
import { stories as scrollAreaStories } from "@/stories/components/scroll-area.stories";
import { stories as selectStories } from "@/stories/components/select.stories";
import { stories as separatorStories } from "@/stories/components/separator.stories";
import { stories as sheetStories } from "@/stories/components/sheet.stories";
import { stories as sidebarStories } from "@/stories/components/sidebar.stories";
import { stories as skeletonStories } from "@/stories/components/skeleton.stories";
import { stories as sliderStories } from "@/stories/components/slider.stories";
import { stories as spinnerStories } from "@/stories/components/spinner.stories";
import { stories as switchStories } from "@/stories/components/switch.stories";
import { stories as tableStories } from "@/stories/components/table.stories";
import { stories as tabsStories } from "@/stories/components/tabs.stories";
import { stories as textareaStories } from "@/stories/components/textarea.stories";
import { stories as toastStories } from "@/stories/components/toast.stories";
import { stories as toggleStories } from "@/stories/components/toggle.stories";
import { stories as toggleGroupStories } from "@/stories/components/toggle-group.stories";
import { stories as tooltipStories } from "@/stories/components/tooltip.stories";
import { stories as traceStories } from "@/stories/components/trace.stories";
import type { StorySlug } from "@/stories/manifest";
import { stories as signInStories } from "@/stories/pages/sign-in.stories";

/**
 * Story files by slug. Client-only: import this from Client Components, never
 * from Server Components (story files use hooks). Typed against the manifest,
 * so every manifest entry needs exactly one story file here.
 */
export const storyFiles: Record<StorySlug, StoryFile> = {
  button: buttonStories,
  "button-group": buttonGroupStories,
  toggle: toggleStories,
  "toggle-group": toggleGroupStories,
  input: inputStories,
  textarea: textareaStories,
  "input-group": inputGroupStories,
  "input-otp": inputOtpStories,
  label: labelStories,
  field: fieldStories,
  checkbox: checkboxStories,
  "radio-group": radioGroupStories,
  switch: switchStories,
  slider: sliderStories,
  select: selectStories,
  "native-select": nativeSelectStories,
  combobox: comboboxStories,
  calendar: calendarStories,
  dialog: dialogStories,
  "alert-dialog": alertDialogStories,
  sheet: sheetStories,
  drawer: drawerStories,
  popover: popoverStories,
  tooltip: tooltipStories,
  "hover-card": hoverCardStories,
  "dropdown-menu": dropdownMenuStories,
  "context-menu": contextMenuStories,
  menubar: menubarStories,
  command: commandStories,
  toast: toastStories,
  tabs: tabsStories,
  breadcrumb: breadcrumbStories,
  pagination: paginationStories,
  "navigation-menu": navigationMenuStories,
  sidebar: sidebarStories,
  card: cardStories,
  avatar: avatarStories,
  badge: badgeStories,
  kbd: kbdStories,
  table: tableStories,
  item: itemStories,
  empty: emptyStories,
  accordion: accordionStories,
  collapsible: collapsibleStories,
  carousel: carouselStories,
  alert: alertStories,
  progress: progressStories,
  skeleton: skeletonStories,
  spinner: spinnerStories,
  separator: separatorStories,
  "scroll-area": scrollAreaStories,
  resizable: resizableStories,
  attachment: attachmentStories,
  bubble: bubbleStories,
  message: messageStories,
  "message-scroller": messageScrollerStories,
  "code-block": codeBlockStories,
  marker: markerStories,
  questionnaire: questionnaireStories,
  trace: traceStories,
  "sign-in": signInStories,
};
