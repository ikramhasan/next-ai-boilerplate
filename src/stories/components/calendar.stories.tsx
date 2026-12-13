import { useState } from "react";
import type { DateRange } from "react-day-picker";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

const TODAY = new Date();
TODAY.setHours(0, 0, 0, 0);

function BasicCalendar() {
  const [date, setDate] = useState<Date | undefined>();
  return (
    <Calendar
      mode="single"
      selected={date}
      onSelect={setDate}
      aria-label="Event date"
    />
  );
}

function DefaultValueCalendar() {
  const [date, setDate] = useState<Date | undefined>(addDays(TODAY, 5));
  return <Calendar mode="single" selected={date} onSelect={setDate} />;
}

function YearPickerCalendar() {
  const [date, setDate] = useState<Date | undefined>(TODAY);
  return (
    <Calendar
      mode="single"
      captionLayout="dropdown"
      selected={date}
      onSelect={setDate}
    />
  );
}

function ControlledCalendar() {
  const [date, setDate] = useState<Date | undefined>(TODAY);
  const [month, setMonth] = useState(TODAY);
  return (
    <div className="flex flex-col items-center gap-4">
      <Calendar
        mode="single"
        selected={date}
        onSelect={setDate}
        month={month}
        onMonthChange={setMonth}
      />
      <p className="text-sm text-muted-foreground">
        Selected:{" "}
        <span className="font-medium text-foreground">
          {date ? date.toDateString() : "None"}
        </span>
      </p>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="tertiary"
          onClick={() => {
            setDate(TODAY);
            setMonth(TODAY);
          }}
        >
          Today
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          onClick={() => {
            const next = addDays(TODAY, 7);
            setDate(next);
            setMonth(next);
          }}
        >
          Next week
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDate(undefined)}>
          Clear
        </Button>
      </div>
    </div>
  );
}

function MinMaxCalendar() {
  const [date, setDate] = useState<Date | undefined>();
  return (
    <div className="flex flex-col items-center gap-4">
      <Calendar
        mode="single"
        selected={date}
        onSelect={setDate}
        disabled={[{ before: TODAY }, { after: addDays(TODAY, 30) }]}
      />
      <p className="text-sm text-muted-foreground">
        Select a date within the next 30 days
      </p>
    </div>
  );
}

function UnavailableCalendar() {
  const [date, setDate] = useState<Date | undefined>();
  return (
    <Calendar
      mode="single"
      selected={date}
      onSelect={setDate}
      disabled={[{ dayOfWeek: [0, 6] }, addDays(TODAY, 2), addDays(TODAY, 3)]}
    />
  );
}

function MultipleCalendar() {
  const [dates, setDates] = useState<Date[] | undefined>([
    TODAY,
    addDays(TODAY, 2),
    addDays(TODAY, 5),
  ]);
  return (
    <div className="flex flex-col items-center gap-4">
      <Calendar mode="multiple" selected={dates} onSelect={setDates} />
      <p className="text-sm text-muted-foreground">
        {dates?.length ?? 0} dates selected
      </p>
    </div>
  );
}

function RangeCalendar() {
  const [range, setRange] = useState<DateRange | undefined>({
    from: addDays(TODAY, -3),
    to: addDays(TODAY, 4),
  });
  return <Calendar mode="range" selected={range} onSelect={setRange} />;
}

function RangeAcrossWeeksCalendar() {
  const [range, setRange] = useState<DateRange | undefined>({
    from: addDays(TODAY, -9),
    to: addDays(TODAY, 9),
  });
  return (
    <Calendar
      mode="range"
      selected={range}
      onSelect={setRange}
      numberOfMonths={2}
      disabled={{ before: addDays(TODAY, -30) }}
    />
  );
}

function MultipleMonthsCalendar() {
  const [date, setDate] = useState<Date | undefined>(TODAY);
  return (
    <Calendar
      mode="single"
      numberOfMonths={2}
      selected={date}
      onSelect={setDate}
    />
  );
}

export const stories: StoryFile = {
  description:
    "A calendar for picking a date, several dates, or a range, built on react-day-picker.",
  stories: [
    { name: "Basic", render: BasicCalendar },
    {
      name: "Disabled",
      render: () => (
        <Calendar mode="single" disabled selected={addDays(TODAY, 2)} />
      ),
    },
    {
      name: "Read only",
      description: "Controlled with no `onSelect`: the value can't change.",
      render: () => <Calendar mode="single" selected={addDays(TODAY, 2)} />,
    },
    { name: "Default value", render: DefaultValueCalendar },
    {
      name: "Year picker",
      description: '`captionLayout="dropdown"` picks month and year.',
      render: YearPickerCalendar,
    },
    { name: "Controlled", render: ControlledCalendar },
    { name: "Min and max dates", render: MinMaxCalendar },
    {
      name: "Unavailable dates",
      description: "Weekends and two days next week are unavailable.",
      render: UnavailableCalendar,
    },
    {
      name: "Weeks in month",
      description: "`fixedWeeks` always shows six weeks.",
      render: () => <Calendar mode="single" fixedWeeks />,
    },
    { name: "Multiple selection", render: MultipleCalendar },
    {
      name: "Week numbers",
      render: () => <Calendar mode="single" showWeekNumber />,
    },
    { name: "Multiple months", render: MultipleMonthsCalendar },
    {
      name: "Range",
      description:
        "Solid caps on a soft track (HeroUI RangeCalendar), rounded at each week's edges.",
      render: RangeCalendar,
    },
    {
      name: "Range across months",
      render: RangeAcrossWeeksCalendar,
    },
  ],
};
