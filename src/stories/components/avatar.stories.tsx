import { BellIcon, UserIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";

const CDN = "https://heroui-assets.nyc3.cdn.digitaloceanspaces.com/avatars";
const face = (id: number) =>
  `https://img.heroui.chat/image/avatar?w=400&h=400&u=${id}`;

const USERS = [
  { name: "John Doe", image: `${CDN}/blue.jpg` },
  { name: "Kate Wilson", image: `${CDN}/green.jpg` },
  { name: "Emily Chen", image: `${CDN}/purple.jpg` },
  { name: "Michael Brown", image: `${CDN}/orange.jpg` },
  { name: "Olivia Davis", image: `${CDN}/red.jpg` },
] as const;

const COLORS = ["accent", "default", "success", "warning", "danger"] as const;
const SIZES = ["sm", "default", "lg"] as const;

const initials = (name: string) =>
  name
    .split(" ")
    .map((part) => part[0])
    .join("");

// Returns the avatars themselves (not a component) so AvatarGroup's `max`
// can count them as direct children.
function userAvatars(count = 5) {
  return USERS.slice(0, count).map((user) => (
    <Avatar key={user.name}>
      <AvatarImage alt={user.name} src={user.image} />
      <AvatarFallback>{initials(user.name)}</AvatarFallback>
    </Avatar>
  ));
}

function GreenAvatar({
  size,
  children,
}: {
  size?: (typeof SIZES)[number];
  children?: ReactNode;
}) {
  return (
    <Avatar size={size}>
      <AvatarImage alt="John Doe" src={`${CDN}/green.jpg`} />
      <AvatarFallback>JD</AvatarFallback>
      {children}
    </Avatar>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <p className="text-sm text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

const AVATAR_VARIANTS = [
  { label: "letter", soft: false, content: "AG" },
  { label: "letter soft", soft: true, content: "AG" },
  { label: "icon", soft: false, content: <UserIcon /> },
  { label: "icon soft", soft: true, content: <UserIcon /> },
  { label: "img", soft: false, content: null },
] as const;

const STRIPES =
  "bg-[repeating-linear-gradient(-45deg,transparent_0_10px,color-mix(in_oklab,var(--danger)_12%,transparent)_10px_11px,transparent_11px_21px,color-mix(in_oklab,var(--danger)_28%,transparent)_21px_22px)] bg-[color-mix(in_oklab,var(--danger)_6%,var(--surface))]";

function OverlapDemo({ overlap }: { overlap: "clip" | "ring" }) {
  return (
    <div className={`inline-flex rounded-xl p-6 ${STRIPES}`}>
      <AvatarGroup overlap={overlap} size="lg">
        <Avatar>
          <AvatarImage alt="John" src={`${CDN}/blue.jpg`} />
          <AvatarFallback>JD</AvatarFallback>
        </Avatar>
        <Avatar>
          <AvatarFallback>AB</AvatarFallback>
        </Avatar>
        <Avatar>
          <AvatarImage alt="Emily" src={`${CDN}/purple.jpg`} />
          <AvatarFallback>EC</AvatarFallback>
        </Avatar>
        <Avatar>
          <AvatarFallback>SM</AvatarFallback>
        </Avatar>
        <AvatarGroupCount>+2</AvatarGroupCount>
      </AvatarGroup>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A user image with a fallback, stacked groups, and notification badges.",
  stories: [
    {
      name: "Usage",
      render: () => (
        <>
          <Avatar>
            <AvatarImage alt="John Doe" src={face(3)} />
            <AvatarFallback>JD</AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarImage alt="Blue" src={`${CDN}/blue.jpg`} />
            <AvatarFallback>B</AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarFallback>JR</AvatarFallback>
          </Avatar>
        </>
      ),
    },
    {
      name: "Sizes",
      render: () => (
        <>
          <Avatar size="sm">
            <AvatarImage alt="Small Avatar" src={`${CDN}/blue.jpg`} />
            <AvatarFallback>SM</AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarImage alt="Medium Avatar" src={`${CDN}/purple.jpg`} />
            <AvatarFallback>MD</AvatarFallback>
          </Avatar>
          <Avatar size="lg">
            <AvatarImage alt="Large Avatar" src={`${CDN}/red.jpg`} />
            <AvatarFallback>LG</AvatarFallback>
          </Avatar>
        </>
      ),
    },
    {
      name: "Colors",
      render: () => (
        <>
          {(["default", "accent", "success", "warning", "danger"] as const).map(
            (color) => (
              <Avatar key={color} color={color}>
                <AvatarFallback>
                  {color.slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            ),
          )}
        </>
      ),
    },
    {
      name: "Variants",
      render: () => (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="w-24 shrink-0" />
            {COLORS.map((color) => (
              <div
                key={color}
                className="flex w-20 shrink-0 items-center justify-center"
              >
                <span className="text-xs text-muted-foreground capitalize">
                  {color}
                </span>
              </div>
            ))}
          </div>
          <Separator />
          {AVATAR_VARIANTS.map((row) => (
            <div key={row.label} className="flex items-center gap-3">
              <div className="w-24 shrink-0 text-sm text-muted-foreground">
                {row.label}
              </div>
              {COLORS.map((color, index) => (
                <div
                  key={color}
                  className="flex w-20 shrink-0 items-center justify-center"
                >
                  <Avatar color={color} variant={row.soft ? "soft" : undefined}>
                    {row.content === null ? (
                      <>
                        <AvatarImage
                          alt={`Avatar ${color}`}
                          src={face([3, 4, 5, 8, 16][index] ?? 3)}
                        />
                        <AvatarFallback>
                          {color.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </>
                    ) : (
                      <AvatarFallback>{row.content}</AvatarFallback>
                    )}
                  </Avatar>
                </div>
              ))}
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "Fallback content",
      render: () => (
        <>
          <Avatar>
            <AvatarFallback>JD</AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarFallback>
              <UserIcon />
            </AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarImage
              alt="Delayed Avatar"
              src="https://invalid-url-to-show-fallback.invalid/image.jpg"
            />
            <AvatarFallback delay={600}>NA</AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarFallback className="bg-linear-to-br from-primary to-danger text-primary-foreground">
              GB
            </AvatarFallback>
          </Avatar>
        </>
      ),
    },
    {
      name: "Group",
      render: () => <AvatarGroup>{userAvatars(4)}</AvatarGroup>,
    },
    {
      name: "Group max",
      render: () => <AvatarGroup max={3}>{userAvatars()}</AvatarGroup>,
    },
    {
      name: "Group with count",
      render: () => (
        <AvatarGroup size="sm">
          {userAvatars(3)}
          <AvatarGroupCount>+9</AvatarGroupCount>
        </AvatarGroup>
      ),
    },
    {
      name: "Group sizes",
      render: () => (
        <div className="flex flex-col items-center gap-6">
          <Labeled label="Small">
            <AvatarGroup size="sm">{userAvatars(4)}</AvatarGroup>
          </Labeled>
          <Labeled label="Medium (default)">
            <AvatarGroup>{userAvatars(4)}</AvatarGroup>
          </Labeled>
          <Labeled label="Large">
            <AvatarGroup size="lg">{userAvatars(4)}</AvatarGroup>
          </Labeled>
        </div>
      ),
    },
    {
      name: "Group grid",
      render: () => (
        <AvatarGroup grid max={5}>
          {userAvatars()}
        </AvatarGroup>
      ),
    },
    {
      name: "Group overlap",
      render: () => (
        <div className="flex flex-col items-start gap-6">
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">clip</p>
            <OverlapDemo overlap="clip" />
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">ring</p>
            <OverlapDemo overlap="ring" />
          </div>
        </div>
      ),
    },
    {
      name: "Badge",
      description:
        "AvatarBadge has the look of HeroUI's Badge: a dot when empty, a pill with content.",
      render: () => (
        <>
          <GreenAvatar>
            <AvatarBadge color="danger" placement="top-right">
              5
            </AvatarBadge>
          </GreenAvatar>
          <Avatar>
            <AvatarImage alt="Orange" src={`${CDN}/orange.jpg`} />
            <AvatarFallback>AB</AvatarFallback>
            <AvatarBadge placement="top-right">New</AvatarBadge>
          </Avatar>
          <Avatar>
            <AvatarImage alt="Blue" src={`${CDN}/blue.jpg`} />
            <AvatarFallback>CD</AvatarFallback>
            <AvatarBadge color="success" />
          </Avatar>
        </>
      ),
    },
    {
      name: "Badge variants",
      render: () => (
        <div className="flex flex-col gap-8">
          {(["primary", "secondary", "soft"] as const).map((variant, index) => (
            <Fragment key={variant}>
              <div className="flex flex-col gap-4">
                <h3 className="text-sm font-semibold text-muted-foreground capitalize">
                  {variant}
                </h3>
                <div className="flex items-center gap-6">
                  {COLORS.map((color) => (
                    <GreenAvatar key={color}>
                      <AvatarBadge
                        color={color}
                        variant={variant}
                        placement="top-right"
                      >
                        5
                      </AvatarBadge>
                    </GreenAvatar>
                  ))}
                </div>
              </div>
              {index < 2 && <Separator />}
            </Fragment>
          ))}
        </div>
      ),
    },
    {
      name: "Badge sizes",
      render: () =>
        SIZES.map((size) => (
          <GreenAvatar key={size} size={size}>
            <AvatarBadge color="danger" size={size} placement="top-right">
              5
            </AvatarBadge>
          </GreenAvatar>
        )),
    },
    {
      name: "Badge placements",
      render: () => (
        <div className="flex items-center gap-8">
          {(
            ["top-right", "top-left", "bottom-right", "bottom-left"] as const
          ).map((placement) => (
            <div key={placement} className="flex flex-col items-center gap-2">
              <GreenAvatar>
                <AvatarBadge placement={placement} />
              </GreenAvatar>
              <span className="text-xs text-muted-foreground">{placement}</span>
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "Badge with content",
      render: () => (
        <>
          {["5", "New", "99+"].map((content) => (
            <GreenAvatar key={content}>
              <AvatarBadge color="danger" placement="top-right">
                {content}
              </AvatarBadge>
            </GreenAvatar>
          ))}
          <GreenAvatar>
            <AvatarBadge placement="top-right">
              <BellIcon />
            </AvatarBadge>
          </GreenAvatar>
        </>
      ),
    },
  ],
};
