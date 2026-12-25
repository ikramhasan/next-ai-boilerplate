import type { StoryFile } from "@/components/storyboard/types";
import { stories as accordionStories } from "@/stories/components/accordion.stories";
import { stories as adminAuditLogStories } from "@/stories/components/admin-audit-log.stories";
import { stories as adminChatViewStories } from "@/stories/components/admin-chat-view.stories";
import { stories as adminFeedbackStories } from "@/stories/components/admin-feedback.stories";
import { stories as adminGiftsStories } from "@/stories/components/admin-gifts.stories";
import { stories as adminReferralsStories } from "@/stories/components/admin-referrals.stories";
import { stories as adminReportsStories } from "@/stories/components/admin-reports.stories";
import { stories as adminRevenueStories } from "@/stories/components/admin-revenue.stories";
import { stories as adminSettingsStories } from "@/stories/components/admin-settings.stories";
import { stories as adminStatStories } from "@/stories/components/admin-stat.stories";
import { stories as adminUserActionsStories } from "@/stories/components/admin-user-actions.stories";
import { stories as adminUserChatsStories } from "@/stories/components/admin-user-chats.stories";
import { stories as adminUserDetailStories } from "@/stories/components/admin-user-detail.stories";
import { stories as adminUsersTableStories } from "@/stories/components/admin-users-table.stories";
import { stories as adminWaitlistStories } from "@/stories/components/admin-waitlist.stories";
import { stories as agentProgressStories } from "@/stories/components/agent-progress.stories";
import { stories as alertStories } from "@/stories/components/alert.stories";
import { stories as alertDialogStories } from "@/stories/components/alert-dialog.stories";
import { stories as announcementStories } from "@/stories/components/announcement.stories";
import { stories as answerFilesStories } from "@/stories/components/answer-files.stories";
import { stories as attachmentStories } from "@/stories/components/attachment.stories";
import { stories as audioPlayerStories } from "@/stories/components/audio-player.stories";
import { stories as avatarStories } from "@/stories/components/avatar.stories";
import { stories as badgeStories } from "@/stories/components/badge.stories";
import { stories as branchNavigatorStories } from "@/stories/components/branch-navigator.stories";
import { stories as breadcrumbStories } from "@/stories/components/breadcrumb.stories";
import { stories as bubbleStories } from "@/stories/components/bubble.stories";
import { stories as buttonStories } from "@/stories/components/button.stories";
import { stories as buttonGroupStories } from "@/stories/components/button-group.stories";
import { stories as calendarStories } from "@/stories/components/calendar.stories";
import { stories as cardStories } from "@/stories/components/card.stories";
import { stories as carouselStories } from "@/stories/components/carousel.stories";
import { stories as chartStories } from "@/stories/components/chart.stories";
import { stories as chatComposerStories } from "@/stories/components/chat-composer.stories";
import { stories as chatErrorStories } from "@/stories/components/chat-error.stories";
import { stories as chatListViewStories } from "@/stories/components/chat-list-view.stories";
import { stories as chatLoaderStories } from "@/stories/components/chat-loader.stories";
import { stories as chatMessageStories } from "@/stories/components/chat-message.stories";
import { stories as chatMessageActionsStories } from "@/stories/components/chat-message-actions.stories";
import { stories as chatNoticeStories } from "@/stories/components/chat-notice.stories";
import { stories as chatReplyStories } from "@/stories/components/chat-reply.stories";
import { stories as chatSourceStories } from "@/stories/components/chat-source.stories";
import { stories as chatToolStories } from "@/stories/components/chat-tool.stories";
import { stories as chatTurnStories } from "@/stories/components/chat-turn.stories";
import { stories as checkboxStories } from "@/stories/components/checkbox.stories";
import { stories as codeBlockStories } from "@/stories/components/code-block.stories";
import { stories as collapsibleStories } from "@/stories/components/collapsible.stories";
import { stories as comboboxStories } from "@/stories/components/combobox.stories";
import { stories as commandStories } from "@/stories/components/command.stories";
import { stories as composerDictationStories } from "@/stories/components/composer-dictation.stories";
import { stories as composerTrayStories } from "@/stories/components/composer-tray.stories";
import { stories as connectCardStories } from "@/stories/components/connect-card.stories";
import { stories as connectionCardStories } from "@/stories/components/connection-card.stories";
import { stories as connectionStatusStories } from "@/stories/components/connection-status.stories";
import { stories as contextMenuStories } from "@/stories/components/context-menu.stories";
import { stories as contextMeterStories } from "@/stories/components/context-meter.stories";
import { stories as conversationListStories } from "@/stories/components/conversation-list.stories";
import { stories as creditMeterStories } from "@/stories/components/credit-meter.stories";
import { stories as dialogStories } from "@/stories/components/dialog.stories";
import { stories as drawerStories } from "@/stories/components/drawer.stories";
import { stories as dropZoneStories } from "@/stories/components/drop-zone.stories";
import { stories as dropdownMenuStories } from "@/stories/components/dropdown-menu.stories";
import { stories as emailChangeDialogStories } from "@/stories/components/email-change-dialog.stories";
import { stories as emptyStories } from "@/stories/components/empty.stories";
import { stories as feedbackDialogStories } from "@/stories/components/feedback-dialog.stories";
import { stories as fieldStories } from "@/stories/components/field.stories";
import { stories as floatingTocStories } from "@/stories/components/floating-toc.stories";
import { stories as horizontalScrollStories } from "@/stories/components/horizontal-scroll.stories";
import { stories as hoverCardStories } from "@/stories/components/hover-card.stories";
import { stories as inputStories } from "@/stories/components/input.stories";
import { stories as inputGroupStories } from "@/stories/components/input-group.stories";
import { stories as inputOtpStories } from "@/stories/components/input-otp.stories";
import { stories as itemStories } from "@/stories/components/item.stories";
import { stories as kbdStories } from "@/stories/components/kbd.stories";
import { stories as labelStories } from "@/stories/components/label.stories";
import { stories as loaderStories } from "@/stories/components/loader.stories";
import { stories as markdownStories } from "@/stories/components/markdown.stories";
import { stories as markerStories } from "@/stories/components/marker.stories";
import { stories as mcpServersStories } from "@/stories/components/mcp-servers.stories";
import { stories as memoryToolsStories } from "@/stories/components/memory-tools.stories";
import { stories as menubarStories } from "@/stories/components/menubar.stories";
import { stories as messageStories } from "@/stories/components/message.stories";
import { stories as messageAttachmentStories } from "@/stories/components/message-attachment.stories";
import { stories as messageCreditsStories } from "@/stories/components/message-credits.stories";
import { stories as messageScrollerStories } from "@/stories/components/message-scroller.stories";
import { stories as messageTimeStories } from "@/stories/components/message-time.stories";
import { stories as messageUsageStories } from "@/stories/components/message-usage.stories";
import { stories as micSelectorStories } from "@/stories/components/mic-selector.stories";
import { stories as modelPickerPermissionsStories } from "@/stories/components/model-picker-permissions.stories";
import { stories as modelSelectorStories } from "@/stories/components/model-selector.stories";
import { stories as nativeSelectStories } from "@/stories/components/native-select.stories";
import { stories as navigationMenuStories } from "@/stories/components/navigation-menu.stories";
import { stories as packPickerStories } from "@/stories/components/pack-picker.stories";
import { stories as paginationStories } from "@/stories/components/pagination.stories";
import { stories as popoverStories } from "@/stories/components/popover.stories";
import { stories as progressStories } from "@/stories/components/progress.stories";
import { stories as promptInputStories } from "@/stories/components/prompt-input.stories";
import { stories as promptSuggestionStories } from "@/stories/components/prompt-suggestion.stories";
import { stories as questionnaireStories } from "@/stories/components/questionnaire.stories";
import { stories as radioGroupStories } from "@/stories/components/radio-group.stories";
import { stories as reasoningStories } from "@/stories/components/reasoning.stories";
import { stories as referralsStories } from "@/stories/components/referrals.stories";
import { stories as reportShareStories } from "@/stories/components/report-share.stories";
import { stories as resizableStories } from "@/stories/components/resizable.stories";
import { stories as runInspectorStories } from "@/stories/components/run-inspector.stories";
import { stories as scrollAreaStories } from "@/stories/components/scroll-area.stories";
import { stories as selectStories } from "@/stories/components/select.stories";
import { stories as separatorStories } from "@/stories/components/separator.stories";
import { stories as shareDialogStories } from "@/stories/components/share-dialog.stories";
import { stories as sharedChatConversationStories } from "@/stories/components/shared-chat-conversation.stories";
import { stories as sharedChatsStories } from "@/stories/components/shared-chats.stories";
import { stories as sheetStories } from "@/stories/components/sheet.stories";
import { stories as sidebarStories } from "@/stories/components/sidebar.stories";
import { stories as skeletonStories } from "@/stories/components/skeleton.stories";
import { stories as sliderStories } from "@/stories/components/slider.stories";
import { stories as speechInputStories } from "@/stories/components/speech-input.stories";
import { stories as spinnerStories } from "@/stories/components/spinner.stories";
import { stories as switchStories } from "@/stories/components/switch.stories";
import { stories as tableStories } from "@/stories/components/table.stories";
import { stories as tabsStories } from "@/stories/components/tabs.stories";
import { stories as textShimmerStories } from "@/stories/components/text-shimmer.stories";
import { stories as textareaStories } from "@/stories/components/textarea.stories";
import { stories as toastStories } from "@/stories/components/toast.stories";
import { stories as toggleStories } from "@/stories/components/toggle.stories";
import { stories as toggleGroupStories } from "@/stories/components/toggle-group.stories";
import { stories as toolApprovalStories } from "@/stories/components/tool-approval.stories";
import { stories as toolRowStories } from "@/stories/components/tool-row.stories";
import { stories as tooltipStories } from "@/stories/components/tooltip.stories";
import { stories as traceStories } from "@/stories/components/trace.stories";
import { stories as usageDashboardStories } from "@/stories/components/usage-dashboard.stories";
import { stories as userMenuStories } from "@/stories/components/user-menu.stories";
import { stories as userTurnStories } from "@/stories/components/user-turn.stories";
import { stories as voiceVisualizerStories } from "@/stories/components/voice-visualizer.stories";
import { stories as waveformStories } from "@/stories/components/waveform.stories";
import { stories as widgetStories } from "@/stories/components/widget.stories";
import type { StorySlug } from "@/stories/manifest";
import { stories as adminStories } from "@/stories/pages/admin.stories";
import { stories as articleStories } from "@/stories/pages/article.stories";
import { stories as blogStories } from "@/stories/pages/blog.stories";
import { stories as chatStories } from "@/stories/pages/chat.stories";
import { stories as checkEmailStories } from "@/stories/pages/check-email.stories";
import { stories as connectionsStories } from "@/stories/pages/connections.stories";
import { stories as forgotPasswordStories } from "@/stories/pages/forgot-password.stories";
import { stories as giftStories } from "@/stories/pages/gift.stories";
import { stories as inviteStories } from "@/stories/pages/invite.stories";
import { stories as landingStories } from "@/stories/pages/landing.stories";
import { stories as resetPasswordStories } from "@/stories/pages/reset-password.stories";
import { stories as settingsBillingStories } from "@/stories/pages/settings-billing.stories";
import { stories as settingsDictationStories } from "@/stories/pages/settings-dictation.stories";
import { stories as settingsMemoryStories } from "@/stories/pages/settings-memory.stories";
import { stories as settingsPermissionsStories } from "@/stories/pages/settings-permissions.stories";
import { stories as settingsProfileStories } from "@/stories/pages/settings-profile.stories";
import { stories as settingsSecurityStories } from "@/stories/pages/settings-security.stories";
import { stories as settingsUsageStories } from "@/stories/pages/settings-usage.stories";
import { stories as sharedChatStories } from "@/stories/pages/shared-chat.stories";
import { stories as signInStories } from "@/stories/pages/sign-in.stories";
import { stories as signInAlertStories } from "@/stories/pages/sign-in-alert.stories";
import { stories as signUpStories } from "@/stories/pages/sign-up.stories";
import { stories as twoFactorStories } from "@/stories/pages/two-factor.stories";
import { stories as usageStories } from "@/stories/pages/usage.stories";
import { stories as verifyEmailStories } from "@/stories/pages/verify-email.stories";

/**
 * Story files by slug. Client-only: import this from Client Components, never
 * from Server Components (story files use hooks). Typed against the manifest,
 * so every manifest entry needs exactly one story file here.
 */
export const storyFiles: Record<StorySlug, StoryFile> = {
  button: buttonStories,
  reasoning: reasoningStories,
  "drop-zone": dropZoneStories,
  widget: widgetStories,
  chart: chartStories,
  "usage-dashboard": usageDashboardStories,
  "admin-stat": adminStatStories,
  "admin-users-table": adminUsersTableStories,
  "admin-user-actions": adminUserActionsStories,
  "admin-user-detail": adminUserDetailStories,
  "admin-user-chats": adminUserChatsStories,
  "admin-chat-view": adminChatViewStories,
  "admin-feedback": adminFeedbackStories,
  "admin-revenue": adminRevenueStories,
  "admin-gifts": adminGiftsStories,
  "admin-referrals": adminReferralsStories,
  "admin-reports": adminReportsStories,
  "admin-waitlist": adminWaitlistStories,
  "admin-audit-log": adminAuditLogStories,
  "admin-settings": adminSettingsStories,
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
  "floating-toc": floatingTocStories,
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
  "horizontal-scroll": horizontalScrollStories,
  resizable: resizableStories,
  attachment: attachmentStories,
  bubble: bubbleStories,
  message: messageStories,
  "message-scroller": messageScrollerStories,
  "code-block": codeBlockStories,
  marker: markerStories,
  questionnaire: questionnaireStories,
  trace: traceStories,
  "prompt-input": promptInputStories,
  "prompt-suggestion": promptSuggestionStories,
  "model-selector": modelSelectorStories,
  markdown: markdownStories,
  "chat-message-actions": chatMessageActionsStories,
  "chat-tool": chatToolStories,
  "chat-source": chatSourceStories,
  "agent-progress": agentProgressStories,
  "chat-loader": chatLoaderStories,
  loader: loaderStories,
  "text-shimmer": textShimmerStories,
  "chat-list-view": chatListViewStories,
  "branch-navigator": branchNavigatorStories,
  "chat-error": chatErrorStories,
  "chat-notice": chatNoticeStories,
  announcement: announcementStories,
  "chat-turn": chatTurnStories,
  "connection-status": connectionStatusStories,
  "context-meter": contextMeterStories,
  "connection-card": connectionCardStories,
  "connect-card": connectCardStories,
  "model-picker-permissions": modelPickerPermissionsStories,
  "tool-approval": toolApprovalStories,
  "tool-row": toolRowStories,
  "composer-tray": composerTrayStories,
  "mcp-servers": mcpServersStories,
  "memory-tools": memoryToolsStories,
  "credit-meter": creditMeterStories,
  "answer-files": answerFilesStories,
  "pack-picker": packPickerStories,
  "message-credits": messageCreditsStories,
  "message-time": messageTimeStories,
  "message-attachment": messageAttachmentStories,
  "message-usage": messageUsageStories,
  "run-inspector": runInspectorStories,
  "chat-message": chatMessageStories,
  "user-turn": userTurnStories,
  "email-change-dialog": emailChangeDialogStories,
  "feedback-dialog": feedbackDialogStories,
  "chat-composer": chatComposerStories,
  "chat-reply": chatReplyStories,
  "composer-dictation": composerDictationStories,
  "conversation-list": conversationListStories,
  "share-dialog": shareDialogStories,
  referrals: referralsStories,
  "shared-chats": sharedChatsStories,
  "report-share": reportShareStories,
  "user-menu": userMenuStories,
  "shared-chat-conversation": sharedChatConversationStories,
  waveform: waveformStories,
  "audio-player": audioPlayerStories,
  "speech-input": speechInputStories,
  "mic-selector": micSelectorStories,
  "voice-visualizer": voiceVisualizerStories,
  "sign-in": signInStories,
  "check-email": checkEmailStories,
  "forgot-password": forgotPasswordStories,
  "reset-password": resetPasswordStories,
  "settings-profile": settingsProfileStories,
  "settings-security": settingsSecurityStories,
  "settings-dictation": settingsDictationStories,
  "settings-permissions": settingsPermissionsStories,
  "settings-memory": settingsMemoryStories,
  "settings-usage": settingsUsageStories,
  "settings-billing": settingsBillingStories,
  connections: connectionsStories,
  chat: chatStories,
  "shared-chat": sharedChatStories,
  landing: landingStories,
  blog: blogStories,
  article: articleStories,
  "sign-up": signUpStories,
  gift: giftStories,
  invite: inviteStories,
  "two-factor": twoFactorStories,
  "sign-in-alert": signInAlertStories,
  "verify-email": verifyEmailStories,
  usage: usageStories,
  admin: adminStories,
};
