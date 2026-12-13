import { type FormEvent, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "@/components/ui/questionnaire";

const SIGN_IN = [
  ["passkeys", "Passkeys", "Face ID or Touch ID, no passwords"],
  ["magic-link", "Magic link", "A one-time link sent to their inbox"],
  ["oauth", "Google or GitHub", "One click with an account they have"],
] as const;

const PAGES = [
  ["dashboard", "Dashboard", "Projects, usage, and billing"],
  ["settings", "Settings", "Profile, team members, and API keys"],
  ["admin", "Admin", "Feature flags and support tools"],
] as const;

// Shows what the form sent, then lets the reader start over.
function useSubmitted() {
  const [answers, setAnswers] = useState<string | null>(null);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const entries = [...data.keys()]
      .filter((key, index, keys) => keys.indexOf(key) === index)
      .map((key) => `${key}: ${data.getAll(key).join(", ") || "—"}`);
    setAnswers(entries.length ? entries.join(" · ") : "No answers");
  }

  return { answers, onSubmit, reset: () => setAnswers(null) };
}

function Submitted({ answers, reset }: { answers: string; reset: () => void }) {
  return (
    <div className="flex w-full max-w-100 flex-col items-start gap-3 rounded-3xl bg-surface p-4 shadow-surface">
      <p className="text-sm font-semibold">Thanks, that is all I need.</p>
      <p className="text-xs text-muted-foreground">{answers}</p>
      <Button size="sm" variant="tertiary" onClick={reset}>
        Start over
      </Button>
    </div>
  );
}

function DefaultStory() {
  const { answers, onSubmit, reset } = useSubmitted();

  if (answers) {
    return <Submitted answers={answers} reset={reset} />;
  }

  return (
    <Questionnaire className="max-w-100" onSubmit={onSubmit}>
      <QuestionnaireItem name="sign-in" required>
        <QuestionnaireTitle>How should users sign in?</QuestionnaireTitle>
        <QuestionnaireChoices>
          {SIGN_IN.map(([value, label, description]) => (
            <QuestionnaireChoice key={value} value={value}>
              {label}
              <QuestionnaireChoiceDescription>
                {description}
              </QuestionnaireChoiceDescription>
            </QuestionnaireChoice>
          ))}
        </QuestionnaireChoices>
        <QuestionnaireError />
      </QuestionnaireItem>
      <QuestionnaireItem name="pages" multiple>
        <QuestionnaireTitle>Which pages need sign-in?</QuestionnaireTitle>
        <QuestionnaireChoices>
          {PAGES.map(([value, label, description]) => (
            <QuestionnaireChoice key={value} value={value}>
              {label}
              <QuestionnaireChoiceDescription>
                {description}
              </QuestionnaireChoiceDescription>
            </QuestionnaireChoice>
          ))}
        </QuestionnaireChoices>
        <QuestionnaireError />
      </QuestionnaireItem>
      <QuestionnaireItem name="redirect">
        <QuestionnaireTitle>Where should they land after?</QuestionnaireTitle>
        <QuestionnaireDescription>
          A path in your app, such as /dashboard.
        </QuestionnaireDescription>
        <QuestionnaireInput placeholder="/dashboard" />
        <QuestionnaireError />
      </QuestionnaireItem>
      <QuestionnaireActions>
        <QuestionnaireProgress />
        <QuestionnaireSkip />
        <QuestionnaireNext>Continue</QuestionnaireNext>
        <QuestionnaireSubmit>Send</QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  );
}

function ApprovalStory() {
  const { answers, onSubmit, reset } = useSubmitted();

  if (answers) {
    return <Submitted answers={answers} reset={reset} />;
  }

  return (
    <Questionnaire
      className="max-w-100"
      shortcuts="numbers"
      onSubmit={onSubmit}
    >
      <QuestionnaireItem name="permission" required>
        <QuestionnaireTitle>
          Allow the agent to run this command?
        </QuestionnaireTitle>
        <QuestionnaireDescription>
          <code className="rounded-md bg-default px-1.5 py-0.5 font-mono text-xs text-foreground">
            pnpm db:migrate --env production
          </code>
        </QuestionnaireDescription>
        <QuestionnaireChoices>
          <QuestionnaireChoice value="once" defaultChecked>
            Allow once
          </QuestionnaireChoice>
          <QuestionnaireChoice value="always">
            Always allow in this project
          </QuestionnaireChoice>
          <QuestionnaireChoice value="deny">
            Deny
            <QuestionnaireChoiceDescription>
              The agent stops and asks what to do instead
            </QuestionnaireChoiceDescription>
          </QuestionnaireChoice>
        </QuestionnaireChoices>
      </QuestionnaireItem>
      <QuestionnaireActions>
        <QuestionnaireSubmit>Confirm</QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  );
}

function PreviousStory() {
  const { answers, onSubmit, reset } = useSubmitted();

  if (answers) {
    return <Submitted answers={answers} reset={reset} />;
  }

  return (
    <Questionnaire
      className="max-w-100"
      shortcuts="letters"
      onSubmit={onSubmit}
    >
      <QuestionnaireItem name="tone" required>
        <QuestionnaireTitle>Pick a tone for the launch post</QuestionnaireTitle>
        <QuestionnaireChoices>
          <QuestionnaireChoice value="playful">Playful</QuestionnaireChoice>
          <QuestionnaireChoice value="confident">Confident</QuestionnaireChoice>
          <QuestionnaireChoice value="technical">Technical</QuestionnaireChoice>
          <QuestionnaireChoice value="formal" disabled>
            Formal
            <QuestionnaireChoiceDescription>
              Not available for social posts
            </QuestionnaireChoiceDescription>
          </QuestionnaireChoice>
        </QuestionnaireChoices>
        <QuestionnaireError />
      </QuestionnaireItem>
      <QuestionnaireItem name="length" required>
        <QuestionnaireTitle>How long should it be?</QuestionnaireTitle>
        <QuestionnaireChoices>
          <QuestionnaireChoice value="short">One paragraph</QuestionnaireChoice>
          <QuestionnaireChoice value="medium">
            Three paragraphs
          </QuestionnaireChoice>
        </QuestionnaireChoices>
        <QuestionnaireError />
      </QuestionnaireItem>
      <QuestionnaireActions>
        <QuestionnairePrevious />
        <QuestionnaireNext />
        <QuestionnaireSubmit />
      </QuestionnaireActions>
    </Questionnaire>
  );
}

export const stories: StoryFile = {
  description:
    "Questions an agent asks before it acts, one at a time on a card, with step dots and Skip and Continue.",
  stories: [
    {
      name: "Default",
      description:
        "A single choice, a multiple choice, and a typed answer. Continue without an answer to see the error.",
      render: DefaultStory,
    },
    {
      name: "Approval",
      description:
        "One required question with number shortcuts (press 1–3, then Enter).",
      render: ApprovalStory,
    },
    {
      name: "Previous and shortcuts",
      description:
        "Letter shortcuts, a disabled choice, and a Previous button instead of step dots.",
      render: PreviousStory,
    },
  ],
};
