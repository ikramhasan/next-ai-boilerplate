import { useTranslations } from "next-intl";
import { CaptchaPlaceholder } from "@/components/auth/form-parts";
import {
  ReportShareContent,
  type SendShareReport,
} from "@/components/share/report-share";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";

function Story({ failing }: { failing?: boolean }) {
  const t = useTranslations("sharing.report");
  const send: SendShareReport = async () => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    return failing ? t("errors.rateLimited") : null;
  };
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="secondary" />}>
        {t("open")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[420px]">
        <ReportShareContent
          captcha={<CaptchaPlaceholder />}
          onSend={send}
          onClose={() => undefined}
        />
      </DialogContent>
    </Dialog>
  );
}

export const stories: StoryFile = {
  description:
    "Reporting a public link from its page, signed out included: a reason, a few words if the reader likes, the human check.",
  stories: [
    { name: "Report", render: () => <Story /> },
    { name: "Refused", render: () => <Story failing /> },
  ],
};
