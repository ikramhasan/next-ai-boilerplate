import {
  BanIcon,
  CircleAlertIcon,
  MicIcon,
  MicOffIcon,
  UnplugIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  MicSelector,
  MicSelectorDescription,
  type MicSelectorDevice,
  MicSelectorFooter,
  MicSelectorItem,
  MicSelectorItemChip,
  MicSelectorItemIcon,
  MicSelectorItemLabel,
  MicSelectorItemNote,
  MicSelectorLabel,
  MicSelectorLevelMeter,
  MicSelectorList,
  MicSelectorListHeader,
  MicSelectorMuteButton,
  MicSelectorMuteIcon,
  MicSelectorPopover,
  type MicSelectorState,
  MicSelectorStatus,
  MicSelectorStatusAction,
  MicSelectorStatusDescription,
  MicSelectorStatusIcon,
  MicSelectorStatusTitle,
  MicSelectorTrigger,
  MicSelectorValue,
  MicSelectorWaveform,
  useMicSelector,
} from "@/components/ui/mic-selector";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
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

// One screen per state in place of the list. Each shows only while the
// selector is in its state; the action asks for the microphone (or, for
// "empty", reads the devices again).
function StatusScreens() {
  return (
    <>
      <MicSelectorStatus status="prompt">
        <MicSelectorStatusIcon>
          <MicIcon />
        </MicSelectorStatusIcon>
        <MicSelectorStatusTitle>Use your microphone</MicSelectorStatusTitle>
        <MicSelectorStatusDescription>
          Choose an input and check its level.
        </MicSelectorStatusDescription>
        <MicSelectorStatusAction>Allow microphone</MicSelectorStatusAction>
      </MicSelectorStatus>
      <MicSelectorStatus status="denied">
        <MicSelectorStatusIcon>
          <MicOffIcon />
        </MicSelectorStatusIcon>
        <MicSelectorStatusTitle>Microphone blocked</MicSelectorStatusTitle>
        <MicSelectorStatusDescription>
          Allow it in your browser's site settings.
        </MicSelectorStatusDescription>
        <MicSelectorStatusAction>Try again</MicSelectorStatusAction>
      </MicSelectorStatus>
      <MicSelectorStatus status="empty">
        <MicSelectorStatusIcon>
          <UnplugIcon />
        </MicSelectorStatusIcon>
        <MicSelectorStatusTitle>No microphone found</MicSelectorStatusTitle>
        <MicSelectorStatusDescription>
          Connect a microphone, then refresh.
        </MicSelectorStatusDescription>
        <MicSelectorStatusAction>Refresh</MicSelectorStatusAction>
      </MicSelectorStatus>
      <MicSelectorStatus status="unavailable">
        <MicSelectorStatusIcon>
          <CircleAlertIcon />
        </MicSelectorStatusIcon>
        <MicSelectorStatusTitle>Microphone unavailable</MicSelectorStatusTitle>
        <MicSelectorStatusDescription>
          Another app may be using it.
        </MicSelectorStatusDescription>
        <MicSelectorStatusAction>Try again</MicSelectorStatusAction>
      </MicSelectorStatus>
      <MicSelectorStatus status="unsupported">
        <MicSelectorStatusIcon>
          <BanIcon />
        </MicSelectorStatusIcon>
        <MicSelectorStatusTitle>
          Microphone not supported
        </MicSelectorStatusTitle>
        <MicSelectorStatusDescription>
          This browser can't record audio here.
        </MicSelectorStatusDescription>
      </MicSelectorStatus>
    </>
  );
}

// The rows: the list hands each device to the function.
function DeviceList() {
  return (
    <>
      <MicSelectorListHeader>Input device</MicSelectorListHeader>
      <MicSelectorList>
        {(device) => (
          <MicSelectorItem key={device.id} value={device.id}>
            <MicSelectorItemIcon />
            <MicSelectorItemLabel title={device.label}>
              {device.label}
            </MicSelectorItemLabel>
            {device.isDisconnected ? (
              <MicSelectorItemNote>Disconnected</MicSelectorItemNote>
            ) : (
              device.isDefault && (
                <MicSelectorItemChip>Default</MicSelectorItemChip>
              )
            )}
          </MicSelectorItem>
        )}
      </MicSelectorList>
    </>
  );
}

function DevicePopover({ footerMute = false }: { footerMute?: boolean }) {
  return (
    <MicSelectorPopover>
      <StatusScreens />
      <DeviceList />
      <MicSelectorFooter>
        <MicSelectorLevelMeter />
        {footerMute && <MicSelectorMuteButton />}
      </MicSelectorFooter>
    </MicSelectorPopover>
  );
}

// The mute toggle with a tooltip that follows the mute state. The tooltip
// stays out of the way while the list is open.
function MuteButton() {
  const { muted, open } = useMicSelector();
  return (
    <Tooltip disabled={open}>
      <TooltipTrigger render={<MicSelectorMuteButton />} />
      <TooltipContent>
        {muted ? "Unmute microphone" : "Mute microphone"}
      </TooltipContent>
    </Tooltip>
  );
}

function DeviceTrigger() {
  return (
    <MicSelectorTrigger>
      <MicSelectorValue placeholder="Microphone" />
    </MicSelectorTrigger>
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
      <MuteButton />
      <DeviceTrigger />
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
          <DeviceTrigger />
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
      <MuteButton />
      <DeviceTrigger />
      <DevicePopover />
    </MicSelector>
  );
}

const STATES: readonly { value: MicSelectorState; label: string }[] = [
  { value: "prompt", label: "Prompt" },
  { value: "denied", label: "Blocked" },
  { value: "empty", label: "No mic" },
  { value: "unavailable", label: "In use" },
  { value: "ready", label: "Ready" },
];

function States() {
  const [status, setStatus] = useState<MicSelectorState>("prompt");
  return (
    <div className="flex max-w-full flex-col items-center gap-6">
      <Tabs
        value={status}
        onValueChange={(value: MicSelectorState) => setStatus(value)}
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
        <MuteButton />
        <DeviceTrigger />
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
      <MicSelectorTrigger>
        <MicIcon />
        <MicSelectorValue placeholder="Microphone" />
      </MicSelectorTrigger>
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
        <MuteButton />
        <DeviceTrigger />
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
      <MuteButton />
      <DeviceTrigger />
      <DevicePopover />
    </MicSelector>
  );
}

function IconVariant() {
  return (
    <MicSelector variant="icon" devices={DEVICES} getStream={sampleStream}>
      <MicSelectorTrigger>
        <MicIcon />
        <MicSelectorValue placeholder="Microphone" />
      </MicSelectorTrigger>
      <DevicePopover footerMute />
    </MicSelector>
  );
}

export const stories: StoryFile = {
  description:
    "A microphone picker with mute and a live input meter, for voice input and settings. The root owns the devices, permission, mute and meter; you compose the trigger, the popover, one MicSelectorStatus per state, the rows (a function on MicSelectorList) and the footer. The stories use synthetic devices that play a generated voice into the meter, so they never ask for your microphone (except Your microphone).",
  stories: [
    {
      name: "Usage",
      description:
        "Pick the microphone, mute it, and check its level. Open the list to hear each device in the meter. The popover holds the status screens, the list header, a row per device and a footer with the level meter.",
      render: Usage,
    },
    {
      name: "Mute button",
      description:
        "The mute toggle shows the icon; wrap it in a TooltipTrigger for a tooltip (read the mute state with useMicSelector). In a call, a waveform beside it draws the call's own stream, and rests as a flat line while muted.",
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
        "One MicSelectorStatus per state, composed from an icon, title, description and action; each shows only while the state matches. Here the root's status previews each state, so the actions touch no microphone.",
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
