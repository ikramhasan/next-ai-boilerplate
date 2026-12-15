import {
  CircleCheck,
  CircleX,
  CloudUpload,
  Image as ImageIcon,
  Paperclip,
  Upload as UploadIcon,
} from "lucide-react";
import { useLocale } from "next-intl";
import { useEffect, useEffectEvent, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  DropZone,
  DropZoneArea,
  DropZoneDescription,
  DropZoneFileFormatIcon,
  DropZoneFileInfo,
  DropZoneFileItem,
  DropZoneFileList,
  DropZoneFileMeta,
  DropZoneFileName,
  DropZoneFilePreview,
  DropZoneFileProgress,
  DropZoneFileRemoveTrigger,
  DropZoneIcon,
  DropZoneInput,
  DropZoneLabel,
  type DropZoneRejection,
  DropZoneTrigger,
  formatFileSize,
  getFileFormat,
} from "@/components/ui/drop-zone";
import { toast } from "@/components/ui/toast";

const MB = 1024 * 1024;

type UploadStatus = "uploading" | "complete" | "failed";

interface Upload {
  id: string;
  name: string;
  size: number;
  status: UploadStatus;
  progress: number;
  /** Progress points per tick; derived from the name so it's deterministic. */
  step: number;
  /** The simulated upload fails when it reaches this percentage. */
  failAt?: number;
  file?: File;
}

function makeUpload(
  name: string,
  size: number,
  options: Partial<
    Pick<Upload, "status" | "progress" | "failAt" | "file">
  > = {},
): Upload {
  const status = options.status ?? "uploading";
  return {
    id: `${name}-${size}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    size,
    status,
    progress: options.progress ?? (status === "complete" ? 100 : 0),
    step: 3 + (name.length % 6),
    failAt: options.failAt,
    file: options.file,
  };
}

function advance(upload: Upload): Upload {
  if (upload.status !== "uploading") {
    return upload;
  }
  const progress = Math.min(100, upload.progress + upload.step);
  if (upload.failAt !== undefined && progress >= upload.failAt) {
    return { ...upload, progress: upload.failAt, status: "failed" };
  }
  return {
    ...upload,
    progress,
    status: progress >= 100 ? "complete" : "uploading",
  };
}

// Simulates uploads: every 200ms each uploading file advances until it
// completes (or fails at `failAt`). The timer only runs while something
// uploads and stops on unmount.
function useUploads(initial: () => Upload[] = () => []) {
  const [uploads, setUploads] = useState(initial);
  const uploading = uploads.some((upload) => upload.status === "uploading");

  useEffect(() => {
    if (!uploading) {
      return;
    }
    const timer = setInterval(() => {
      setUploads((list) => list.map(advance));
    }, 200);
    return () => clearInterval(timer);
  }, [uploading]);

  return {
    uploads,
    add: (
      files: File[],
      options: { prepend?: boolean; instant?: boolean } = {},
    ) => {
      const added = files.map((file) =>
        makeUpload(file.name, file.size, {
          file,
          status: options.instant ? "complete" : "uploading",
        }),
      );
      setUploads((list) =>
        options.prepend ? [...added, ...list] : [...list, ...added],
      );
    },
    replace: (files: File[]) =>
      setUploads(
        files.map((file) =>
          makeUpload(file.name, file.size, { file, status: "complete" }),
        ),
      ),
    remove: (id: string) =>
      setUploads((list) => list.filter((upload) => upload.id !== id)),
    retry: (id: string) =>
      setUploads((list) =>
        list.map((upload) =>
          upload.id === id
            ? { ...upload, status: "uploading", progress: 0, failAt: undefined }
            : upload,
        ),
      ),
  };
}

function CompleteIcon() {
  return (
    <CircleCheck
      aria-hidden="true"
      className="inline size-3 fill-success stroke-surface"
    />
  );
}

function FailedIcon() {
  return (
    <CircleX
      aria-hidden="true"
      className="inline size-3 fill-danger stroke-surface"
    />
  );
}

function StatusLabel({ status }: { status: UploadStatus }) {
  if (status === "complete") {
    return (
      <>
        <CompleteIcon /> Complete
      </>
    );
  }
  if (status === "failed") {
    return (
      <>
        <FailedIcon /> <span className="text-danger">Failed</span>
      </>
    );
  }
  return "Uploading...";
}

/** "2.2 MB | ✓ Complete", as in HeroUI's With File List demo. */
function StatusMeta({ upload }: { upload: Upload }) {
  const locale = useLocale();
  return (
    <DropZoneFileMeta>
      {formatFileSize(upload.size, locale)}
      <span className="flex items-center gap-1">
        {" | "}
        <StatusLabel status={upload.status} />
      </span>
    </DropZoneFileMeta>
  );
}

/** "2.3 MB | 32%", as in HeroUI's Default and Multiple Files demos. */
function PercentMeta({ upload }: { upload: Upload }) {
  const locale = useLocale();
  return (
    <DropZoneFileMeta>
      {formatFileSize(upload.size, locale)} | {Math.round(upload.progress)}%
    </DropZoneFileMeta>
  );
}

function UploadItem({
  upload,
  onRemove,
  onRetry,
  meta = "percent",
  progress = true,
  preview = false,
}: {
  upload: Upload;
  onRemove: () => void;
  onRetry?: () => void;
  meta?: "percent" | "status" | "size";
  progress?: boolean;
  preview?: boolean;
}) {
  const { format, color } = getFileFormat(upload.name);
  const locale = useLocale();
  return (
    <DropZoneFileItem status={upload.status}>
      {preview && upload.file ? (
        <DropZoneFilePreview file={upload.file} />
      ) : (
        <DropZoneFileFormatIcon format={format} color={color} />
      )}
      <DropZoneFileInfo>
        <DropZoneFileName>{upload.name}</DropZoneFileName>
        {meta === "status" && <StatusMeta upload={upload} />}
        {meta === "percent" && <PercentMeta upload={upload} />}
        {meta === "size" && (
          <DropZoneFileMeta>
            {formatFileSize(upload.size, locale)}
          </DropZoneFileMeta>
        )}
        {progress && upload.status !== "failed" ? (
          <DropZoneFileProgress value={upload.progress} />
        ) : null}
        {upload.status === "failed" && onRetry ? (
          <Button
            variant="destructive-soft"
            size="sm"
            className="mt-2 -ms-1"
            onClick={onRetry}
          >
            Try again
          </Button>
        ) : null}
      </DropZoneFileInfo>
      <DropZoneFileRemoveTrigger
        aria-label={`Remove ${upload.name}`}
        onClick={onRemove}
      />
    </DropZoneFileItem>
  );
}

/** Lists each rejected file and why, in a polite live region. */
function Rejections({ rejections }: { rejections: DropZoneRejection[] }) {
  return (
    <ul aria-live="polite" className="text-[13px] text-danger empty:hidden">
      {rejections.map((rejection) => (
        <li key={`${rejection.file.name}-${rejection.file.size}`}>
          {rejection.file.name}: {rejection.message}
        </li>
      ))}
    </ul>
  );
}

function DefaultStory() {
  const { uploads, add, remove } = useUploads();
  const [rejections, setRejections] = useState<DropZoneRejection[]>([]);
  return (
    <DropZone
      className="w-full max-w-[420px]"
      maxSize={50 * MB}
      onFiles={(accepted, rejected) => {
        add(accepted);
        setRejections(rejected);
      }}
    >
      <DropZoneArea>
        <DropZoneIcon />
        <DropZoneLabel>Drag files here or click to browse</DropZoneLabel>
        <DropZoneDescription>
          Supports JPEG, PNG, PDF, and MP4 up to 50 MB.
        </DropZoneDescription>
        <DropZoneTrigger>Select File</DropZoneTrigger>
      </DropZoneArea>
      <DropZoneInput />
      <Rejections rejections={rejections} />
      <DropZoneFileList>
        {uploads.map((upload) => (
          <UploadItem
            key={upload.id}
            upload={upload}
            onRemove={() => remove(upload.id)}
          />
        ))}
      </DropZoneFileList>
    </DropZone>
  );
}

function WithFileListStory() {
  const { uploads, add, remove, retry } = useUploads(() => [
    makeUpload("Annual report 2025.pdf", 2.2 * MB, { status: "complete" }),
    makeUpload("Hero banner.png", 480 * 1024, { progress: 40 }),
    makeUpload("Onboarding flow.mp4", 8 * MB, {
      status: "failed",
      progress: 35,
    }),
  ]);
  const [rejections, setRejections] = useState<DropZoneRejection[]>([]);
  return (
    <DropZone
      className="w-full max-w-[480px]"
      multiple
      maxSize={10 * MB}
      onFiles={(accepted, rejected) => {
        add(accepted);
        setRejections(rejected);
      }}
    >
      <DropZoneArea>
        <DropZoneIcon />
        <DropZoneLabel>Upload project assets</DropZoneLabel>
        <DropZoneDescription>
          Documents, images, or videos up to 10 MB each.
        </DropZoneDescription>
        <DropZoneTrigger>Add Files</DropZoneTrigger>
      </DropZoneArea>
      <DropZoneInput />
      <Rejections rejections={rejections} />
      <DropZoneFileList>
        {uploads.map((upload) => (
          <UploadItem
            key={upload.id}
            upload={upload}
            meta="status"
            onRemove={() => remove(upload.id)}
            onRetry={() => retry(upload.id)}
          />
        ))}
      </DropZoneFileList>
    </DropZone>
  );
}

function CompactFileListStory() {
  const locale = useLocale();
  const { uploads, remove, retry } = useUploads(() => [
    makeUpload("Logo dark.svg", 24 * 1024, { status: "complete" }),
    makeUpload("Meeting notes.docx", 350 * 1024, { progress: 68 }),
    makeUpload("Demo recording.mp4", 5 * MB, {
      status: "failed",
      progress: 20,
    }),
  ]);
  return (
    <DropZone className="w-full max-w-[480px]">
      <DropZoneFileList>
        {uploads.map((upload) => {
          const { format, color } = getFileFormat(upload.name);
          const size = formatFileSize(upload.size, locale);
          return (
            <DropZoneFileItem key={upload.id} status={upload.status}>
              <DropZoneFileFormatIcon format={format} color={color} />
              <DropZoneFileInfo>
                <DropZoneFileName>{upload.name}</DropZoneFileName>
                {upload.status === "failed" ? (
                  <>
                    <DropZoneFileMeta>{size}</DropZoneFileMeta>
                    <DropZoneFileMeta>
                      Something went wrong, please retry
                    </DropZoneFileMeta>
                    <Button
                      variant="destructive-soft"
                      size="sm"
                      className="mt-2 -ms-1"
                      onClick={() => retry(upload.id)}
                    >
                      Try again
                    </Button>
                  </>
                ) : (
                  <DropZoneFileMeta className="block">
                    {size} |{" "}
                    {upload.status === "complete" ? (
                      <CompleteIcon />
                    ) : (
                      <CloudUpload
                        aria-hidden="true"
                        className="inline size-3 align-[-1px]"
                      />
                    )}{" "}
                    {Math.round(upload.progress)}%
                  </DropZoneFileMeta>
                )}
              </DropZoneFileInfo>
              <DropZoneFileRemoveTrigger
                aria-label={`Remove ${upload.name}`}
                onClick={() => remove(upload.id)}
              />
            </DropZoneFileItem>
          );
        })}
      </DropZoneFileList>
    </DropZone>
  );
}

// Draws a gradient into a PNG `File`, standing in for a picked photo.
async function sampleImage(name: string, from: string, to: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 320;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createLinearGradient(0, 0, 480, 320);
    gradient.addColorStop(0, from);
    gradient.addColorStop(1, to);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 480, 320);
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  return new File([blob ?? new Blob()], name, { type: "image/png" });
}

function ImageOnlyStory() {
  const { uploads, add, remove } = useUploads();
  const [rejections, setRejections] = useState<DropZoneRejection[]>([]);

  // Seeds two sample images once, so the previews show without picking.
  const seed = useEffectEvent((files: File[]) => add(files, { instant: true }));
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      sampleImage("Moodboard cover.png", "#6366f1", "#ec4899"),
      sampleImage("Product shot.png", "#0ea5e9", "#22c55e"),
    ]).then((files) => {
      if (!cancelled) {
        seed(files);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <DropZone
      className="w-full max-w-[420px]"
      accept="image/*"
      multiple
      onFiles={(accepted, rejected) => {
        add(accepted, { instant: true });
        setRejections(rejected);
      }}
    >
      <DropZoneArea>
        <DropZoneIcon>
          <ImageIcon />
        </DropZoneIcon>
        <DropZoneLabel>Drop your images here</DropZoneLabel>
        <DropZoneDescription>
          Accepts PNG, JPG, GIF, WebP, and SVG.
        </DropZoneDescription>
        <DropZoneTrigger>Select Images</DropZoneTrigger>
      </DropZoneArea>
      <DropZoneInput />
      <Rejections rejections={rejections} />
      <DropZoneFileList>
        {uploads.map((upload) => (
          <UploadItem
            key={upload.id}
            upload={upload}
            meta="status"
            progress={false}
            preview
            onRemove={() => remove(upload.id)}
          />
        ))}
      </DropZoneFileList>
    </DropZone>
  );
}

function MaxSizeLimitStory() {
  const { uploads, add, remove } = useUploads();
  const [oversized, setOversized] = useState<string[]>([]);
  return (
    <DropZone
      className="w-full max-w-[420px]"
      multiple
      maxSize={5 * MB}
      onFiles={(accepted, rejected) => {
        add(accepted, { instant: true });
        setOversized(rejected.map((rejection) => rejection.file.name));
      }}
    >
      <DropZoneArea>
        <DropZoneIcon />
        <DropZoneLabel>Attach files (5 MB limit per file)</DropZoneLabel>
        <DropZoneDescription>
          Any file type accepted. Files over 5 MB will be rejected.
        </DropZoneDescription>
        <DropZoneTrigger>Select Files</DropZoneTrigger>
      </DropZoneArea>
      <DropZoneInput />
      {oversized.length > 0 ? (
        <p aria-live="polite" className="text-[13px] text-danger">
          Rejected (over 5 MB): {oversized.join(", ")}
        </p>
      ) : null}
      <DropZoneFileList>
        {uploads.map((upload) => (
          <UploadItem
            key={upload.id}
            upload={upload}
            meta="size"
            progress={false}
            onRemove={() => remove(upload.id)}
          />
        ))}
      </DropZoneFileList>
    </DropZone>
  );
}

function MultipleFilesStory() {
  const { uploads, add, remove } = useUploads();
  return (
    <DropZone
      className="w-full max-w-[480px]"
      multiple
      maxSize={50 * MB}
      onAccept={(files) => add(files, { prepend: true })}
      onReject={(rejections) =>
        toast.add({
          type: "error",
          title: "Some files weren't added",
          description: rejections
            .map((rejection) => `${rejection.file.name}: ${rejection.message}`)
            .join("\n"),
        })
      }
    >
      <DropZoneArea>
        <DropZoneIcon />
        <DropZoneLabel>Add multiple attachments</DropZoneLabel>
        <DropZoneDescription>
          All formats welcome, 50 MB max per file.
        </DropZoneDescription>
        <DropZoneTrigger>Choose Files</DropZoneTrigger>
      </DropZoneArea>
      <DropZoneInput />
      <DropZoneFileList>
        {uploads.map((upload) => (
          <UploadItem
            key={upload.id}
            upload={upload}
            onRemove={() => remove(upload.id)}
          />
        ))}
      </DropZoneFileList>
    </DropZone>
  );
}

function DisabledStory() {
  return (
    <DropZone className="w-full max-w-[420px]" disabled>
      <DropZoneArea>
        <DropZoneIcon />
        <DropZoneLabel>File upload unavailable</DropZoneLabel>
        <DropZoneDescription>
          Uploads are temporarily disabled.
        </DropZoneDescription>
        <DropZoneTrigger>Select File</DropZoneTrigger>
      </DropZoneArea>
      <DropZoneInput />
    </DropZone>
  );
}

function CustomIconStory() {
  const { uploads, replace, remove } = useUploads();
  const [rejections, setRejections] = useState<DropZoneRejection[]>([]);
  return (
    <DropZone
      className="w-full max-w-[420px]"
      accept="image/png,image/jpeg"
      maxSize={2 * MB}
      onFiles={(accepted, rejected) => {
        if (accepted.length > 0) {
          replace(accepted);
        }
        setRejections(rejected);
      }}
    >
      <DropZoneArea>
        <DropZoneIcon>
          <ImageIcon />
        </DropZoneIcon>
        <DropZoneLabel>Set your profile photo</DropZoneLabel>
        <DropZoneDescription>
          PNG or JPG under 2 MB. Best at 400 × 400 px.
        </DropZoneDescription>
        <DropZoneTrigger>Pick Image</DropZoneTrigger>
      </DropZoneArea>
      <DropZoneInput />
      <Rejections rejections={rejections} />
      <DropZoneFileList>
        {uploads.map((upload) => (
          <UploadItem
            key={upload.id}
            upload={upload}
            meta="status"
            progress={false}
            preview
            onRemove={() => remove(upload.id)}
          />
        ))}
      </DropZoneFileList>
    </DropZone>
  );
}

function announce(accepted: File[], rejected: DropZoneRejection[]) {
  if (accepted.length > 0) {
    toast.add({
      type: "success",
      title:
        accepted.length === 1
          ? `Added ${accepted[0]?.name}`
          : `Added ${accepted.length} files`,
    });
  }
  for (const rejection of rejected) {
    toast.add({
      type: "error",
      title: `${rejection.file.name} wasn't added`,
      description: rejection.message,
    });
  }
}

function CustomTriggersStory() {
  return (
    <div className="flex w-full max-w-[480px] flex-col gap-8">
      <DropZone
        multiple
        maxSize={25 * MB}
        accept=".pdf,.docx,.txt"
        onFiles={announce}
      >
        <DropZoneArea>
          <DropZoneIcon />
          <DropZoneLabel>Drag files here to get started</DropZoneLabel>
          <DropZoneDescription>
            PDF, DOCX, or TXT up to 25 MB.
          </DropZoneDescription>
          <DropZoneTrigger variant="default" className="mt-2">
            <UploadIcon />
            Upload Files
          </DropZoneTrigger>
        </DropZoneArea>
        <DropZoneInput />
      </DropZone>
      <DropZone maxSize={10 * MB} onFiles={announce}>
        <DropZoneArea>
          <DropZoneIcon>
            <Paperclip />
          </DropZoneIcon>
          <DropZoneLabel>Attach supporting documents</DropZoneLabel>
          <DropZoneDescription>Any format, 10 MB limit.</DropZoneDescription>
          <DropZoneTrigger variant="link">
            Browse from your device
          </DropZoneTrigger>
        </DropZoneArea>
        <DropZoneInput />
      </DropZone>
      <DropZone accept=".csv,.xlsx" onFiles={announce}>
        <DropZoneArea>
          <DropZoneIcon />
          <DropZoneLabel>Import spreadsheet data</DropZoneLabel>
          <DropZoneDescription>CSV or XLSX files only.</DropZoneDescription>
          <DropZoneTrigger variant="secondary" size="sm" className="mt-2">
            Choose Spreadsheet
          </DropZoneTrigger>
        </DropZoneArea>
        <DropZoneInput />
      </DropZone>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A drag-and-drop file upload area with file type filtering, size limits, and file list preview. Drop files on the area, click it, press Enter or Space on it, or paste into it to pick files.",
  stories: [
    {
      name: "Usage",
      description:
        "Single file, 50 MB limit. Picked files appear below with a simulated upload.",
      render: DefaultStory,
    },
    {
      name: "With file list",
      description:
        "Complete, uploading and failed items. Try again restarts a failed upload; the trash button fades an item out.",
      layout: "padded",
      render: WithFileListStory,
    },
    {
      name: "Compact file list",
      description: "The file list on its own, with the status inline.",
      render: CompactFileListStory,
    },
    {
      name: "Image only",
      description:
        'accept="image/*": dragging other types turns the area red, and dropped ones are listed as rejected. Previews use object URLs.',
      render: ImageOnlyStory,
    },
    {
      name: "Max size limit",
      description: "Files over 5 MB are rejected and named.",
      render: MaxSizeLimitStory,
    },
    {
      name: "Multiple files",
      description: "New files go on top of the list.",
      render: MultipleFilesStory,
    },
    { name: "Disabled", render: DisabledStory },
    {
      name: "Custom icon",
      description: "A picture icon, PNG/JPG only, under 2 MB.",
      render: CustomIconStory,
    },
    {
      name: "Custom triggers",
      description:
        "DropZoneTrigger takes any Button variant: primary with an icon, a link, or a small secondary button.",
      render: CustomTriggersStory,
    },
  ],
};
