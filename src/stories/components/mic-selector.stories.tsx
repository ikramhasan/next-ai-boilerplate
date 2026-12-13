import { useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  MicSelector,
  MicSelectorDescription,
  type MicSelectorDevice,
  MicSelectorFooter,
  MicSelectorLabel,
  MicSelectorLevelMeter,
  MicSelectorList,
  MicSelectorMuteButton,
  MicSelectorMuteIcon,
  MicSelectorPopover,
  type MicSelectorShownState,
  MicSelectorStatus,
  MicSelectorStatusAction,
  MicSelectorStatusDescription,
  MicSelectorStatusIcon,
  MicSelectorStatusTitle,
  MicSelectorTrigger,
  MicSelectorWaveform,
} from "@/components/ui/mic-selector";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { playSampleVoice } from "@/stories/sample-voice";

// Synthetic devices, so the stories never ask for a microphone.
const DEVICES: readonly MicSelectorDevice[] = [
  { id: "macbook-pro", label: "MacBook Pro Microphone", isDefault: true },
  { id: "airpods-pro", label: "AirPods Pro" },
  { id: "shure-mv7", label: "Shure MV7+" },
  { id: "studio-display", label: "Studio Display Mic" },
];

// Each device "hears" a different generated speaker.
const SEEDS: Record<string, number> = {
  "macbook-pro": 1,
  "airpods-pro": 4,
  "shure-mv7": 7,
  "studio-display": 11,
};

// Stands in for `getUserMedia`: a looping sample voice per device. The
// selector stops the tracks when the preview ends, which also stops the
// sample and closes its AudioContext.
function sampleStream(deviceId: string | null) {
  const sample = playSampleVoice({
    seed: SEEDS[deviceId ?? "macbook-pro"] ?? 1,
    loop: true,
  });
  let stopped = false;
  const stopSample = () => {
    if (stopped) {
      return;
    }
    stopped = true;
    sample.stop();
  };
  for (const track of sample.stream.getTracks()) {
    const stopTrack = track.stop.bind(track);
    track.stop = () => {
      stopTrack();
      stopSample();
    };
  }
  return Promise.resolve(sample.stream);
}

const STATUS_TEXT: Record<
  Exclude<MicSelectorShownState, "ready">,
  { title: string; description: string; action?: string }
> = {
  prompt: {
    title: "Use your microphone",
    description: "Choose an input and check its level.",
    action: "Allow microphone",
  },
  denied: {
    title: "Microphone blocked",
    description: "Allow it in your browser's site settings.",
    action: "Try again",
  },
  empty: {
    title: "No microphone found",
    description: "Connect a microphone, then refresh.",
    action: "Refresh",
  },
  unavailable: {
    title: "Microphone unavailable",
    description: "Another app may be using it.",
    action: "Try again",
  },
  unsupported: {
    title: "Microphone not supported",
    description: "This browser can't record audio here.",
  },
};

function StatusBlocks() {
  return (
    <>
      {(
        Object.entries(STATUS_TEXT) as [
          keyof typeof STATUS_TEXT,
          (typeof STATUS_TEXT)[keyof typeof STATUS_TEXT],
        ][]
      ).map(([status, text]) => (
        <MicSelectorStatus key={status} status={status}>
          <MicSelectorStatusIcon />
          <MicSelectorStatusTitle>{text.title}</MicSelectorStatusTitle>
          <MicSelectorStatusDescription>
            {text.description}
          </MicSelectorStatusDescription>
          {text.action && (
            <MicSelectorStatusAction>{text.action}</MicSelectorStatusAction>
          )}
        </MicSelectorStatus>
      ))}
    </>
  );
}

function DevicePopover({ footerMute = false }: { footerMute?: boolean }) {
  return (
    <MicSelectorPopover>
      <StatusBlocks />
      <MicSelectorList />
      <MicSelectorFooter>
        <MicSelectorLevelMeter />
        {footerMute && <MicSelectorMuteButton />}
      </MicSelectorFooter>
    </MicSelectorPopover>
  );
}

function Caption({ children }: { children: string }) {
  return (
    <figcaption className="text-xs text-muted-foreground">
      {children}
    </figcaption>
  );
}

function Usage() {
  return (
    <MicSelector devices={DEVICES} getStream={sampleStream}>
      <MicSelectorMuteButton />
      <MicSelectorTrigger />
      <DevicePopover />
    </MicSelector>
  );
}

// In a call the waveform draws the call's own stream, never the preview.
function InCall() {
  const [call, setCall] = useState<ReturnType<typeof playSampleVoice> | null>(
    null,
  );
  useEffect(() => {
    if (!call) {
      return;
    }
    return () => call.stop();
  }, [call]);
  return (
    <figure className="flex max-w-full min-w-0 flex-col items-center gap-3">
      <div className="flex items-center gap-2">
        <MicSelector
          devices={DEVICES}
          getStream={sampleStream}
          stream={call?.stream ?? null}
        >
          <MicSelectorMuteButton>
            <MicSelectorMuteIcon />
            <MicSelectorWaveform />
          </MicSelectorMuteButton>
          <MicSelectorTrigger />
          <DevicePopover />
        </MicSelector>
        <Button
          size="sm"
          variant={call ? "secondary" : "default"}
          onClick={() =>
            setCall(call ? null : playSampleVoice({ seed: 5, loop: true }))
          }
        >
          {call ? "Leave" : "Join call"}
        </Button>
      </div>
      <Caption>Icon and waveform, in a call</Caption>
    </figure>
  );
}

function MuteButtonStory() {
  return (
    <div className="flex flex-col items-center gap-10">
      <figure className="flex flex-col items-center gap-3">
        <Usage />
        <Caption>Icon</Caption>
      </figure>
      <InCall />
    </div>
  );
}

// No props: the browser's own devices and microphone.
function YourMicrophone() {
  return (
    <MicSelector>
      <MicSelectorMuteButton />
      <MicSelectorTrigger />
      <DevicePopover />
    </MicSelector>
  );
}

const STATES: readonly { value: MicSelectorShownState; label: string }[] = [
  { value: "prompt", label: "Prompt" },
  { value: "denied", label: "Blocked" },
  { value: "empty", label: "No mic" },
  { value: "unavailable", label: "In use" },
  { value: "ready", label: "Ready" },
];

function States() {
  const [status, setStatus] = useState<MicSelectorShownState>("prompt");
  return (
    <div className="flex max-w-full flex-col items-center gap-6">
      <Tabs
        value={status}
        onValueChange={(value: MicSelectorShownState) => setStatus(value)}
      >
        <TabsList aria-label="Microphone state">
          {STATES.map((state) => (
            <TabsTrigger key={state.value} value={state.value}>
              {state.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <MicSelector devices={DEVICES} status={status}>
        <MicSelectorMuteButton />
        <MicSelectorTrigger />
        <DevicePopover />
      </MicSelector>
    </div>
  );
}

function Settings() {
  return (
    <MicSelector
      variant="select"
      devices={DEVICES}
      getStream={sampleStream}
      className="w-72"
    >
      <MicSelectorLabel>Microphone</MicSelectorLabel>
      <MicSelectorTrigger />
      <MicSelectorDescription>
        Follows your system default unless you pick one.
      </MicSelectorDescription>
      <DevicePopover footerMute />
    </MicSelector>
  );
}

function Controlled() {
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  return (
    <div className="flex flex-col items-center gap-4">
      <MicSelector
        devices={DEVICES}
        getStream={sampleStream}
        deviceId={deviceId}
        onDeviceChange={setDeviceId}
        muted={muted}
        onMutedChange={setMuted}
      >
        <MicSelectorMuteButton />
        <MicSelectorTrigger />
        <DevicePopover />
      </MicSelector>
      <dl className="grid grid-cols-[auto_auto] items-baseline gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">deviceId</dt>
        <dd className="font-mono">{JSON.stringify(deviceId)}</dd>
        <dt className="text-muted-foreground">muted</dt>
        <dd className="font-mono">{String(muted)}</dd>
      </dl>
    </div>
  );
}

function Disabled() {
  return (
    <MicSelector devices={DEVICES} getStream={sampleStream} disabled>
      <MicSelectorMuteButton />
      <MicSelectorTrigger />
      <DevicePopover />
    </MicSelector>
  );
}

function IconVariant() {
  return (
    <MicSelector variant="icon" devices={DEVICES} getStream={sampleStream}>
      <MicSelectorTrigger />
      <DevicePopover footerMute />
    </MicSelector>
  );
}

export const stories: StoryFile = {
  description:
    "A microphone picker with mute and a live input meter, for voice input and settings. The stories use synthetic devices that play a generated voice into the meter, so they never ask for your microphone (except Your microphone).",
  stories: [
    {
      name: "Usage",
      description:
        "Pick the microphone, mute it, and check its level. Open the list to hear each device in the meter.",
      render: Usage,
    },
    {
      name: "Mute button",
      description:
        "The mute toggle shows the icon with a tooltip. In a call, a waveform beside it draws the call's own stream, and rests as a flat line while muted.",
      render: MuteButtonStory,
    },
    {
      name: "Your microphone",
      description:
        "Needs microphone permission. With no props it uses your own devices; nothing is asked until you press Allow microphone. Blocked, missing, or busy microphones show their state.",
      render: YourMicrophone,
    },
    {
      name: "States",
      description:
        "One Status block per state. Here the root's status previews each state, so the actions touch no microphone.",
      render: States,
    },
    {
      name: "Settings",
      description:
        'variant="select" is a labeled field for settings, with mute next to the meter in the footer.',
      render: Settings,
    },
    {
      name: "Controlled",
      description:
        "Control deviceId and muted. null follows the system default; picking the Default row sets it back to null.",
      render: Controlled,
    },
    {
      name: "Disabled",
      description:
        "Dims the control once and opens no microphone, such as while a call connects.",
      render: Disabled,
    },
    {
      name: "Icon variant",
      description:
        'variant="icon" is a 32px button for tight toolbars; the device name is kept for screen readers.',
      render: IconVariant,
    },
  ],
};
