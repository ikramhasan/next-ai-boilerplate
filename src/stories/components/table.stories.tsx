import { ChevronLeftIcon, ChevronRightIcon, InboxIcon } from "lucide-react";
import type { StoryFile } from "@/components/storyboard/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox, CheckboxGroup } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const USERS = [
  { id: "1", name: "Kate Moore", role: "CEO", status: "Active" },
  { id: "2", name: "John Smith", role: "CTO", status: "Active" },
  { id: "3", name: "Sara Johnson", role: "CMO", status: "On Leave" },
  { id: "4", name: "Michael Brown", role: "CFO", status: "Active" },
] as const;

const EMAILS: Record<string, string> = {
  "1": "kate@acme.com",
  "2": "john@acme.com",
  "3": "sara@acme.com",
  "4": "michael@acme.com",
};

const STATUS_COLOR = {
  Active: "success",
  "On Leave": "warning",
} as const;

function Header({ withCheckbox = false }: { withCheckbox?: boolean }) {
  return (
    <TableHeader>
      <TableRow>
        {withCheckbox ? (
          <TableHead>
            <Checkbox parent aria-label="Select all" />
          </TableHead>
        ) : null}
        <TableHead>Name</TableHead>
        <TableHead>Role</TableHead>
        <TableHead>Status</TableHead>
        <TableHead>Email</TableHead>
      </TableRow>
    </TableHeader>
  );
}

function TeamTable({ variant }: { variant?: "primary" | "secondary" }) {
  return (
    <Table variant={variant} aria-label="Team members" className="min-w-150">
      <Header />
      <TableBody>
        {USERS.map((user) => (
          <TableRow key={user.id}>
            <TableCell>{user.name}</TableCell>
            <TableCell>{user.role}</TableCell>
            <TableCell>{user.status}</TableCell>
            <TableCell>{EMAILS[user.id]}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export const stories: StoryFile = {
  description:
    "Structured rows and columns on a surface-secondary shell, with hover, selection and dividers.",
  layout: "padded",
  stories: [
    {
      name: "Basic",
      render: () => <TeamTable />,
    },
    {
      name: "Secondary variant",
      description:
        "No shell: the header is a rounded pill and every row has a divider.",
      render: () => <TeamTable variant="secondary" />,
    },
    {
      name: "Selection",
      description:
        "Rows holding a checked checkbox get the selected tint. The header checkbox selects all.",
      render: () => (
        <CheckboxGroup
          aria-label="Selected team members"
          allValues={USERS.map((user) => user.id)}
          defaultValue={["2"]}
          className="w-full"
        >
          <Table aria-label="Table with selection" className="min-w-150">
            <Header withCheckbox />
            <TableBody>
              {USERS.map((user) => (
                <TableRow key={user.id}>
                  <TableCell>
                    <Checkbox
                      value={user.id}
                      aria-label={`Select ${user.name}`}
                    />
                  </TableCell>
                  <TableCell>{user.name}</TableCell>
                  <TableCell>{user.role}</TableCell>
                  <TableCell>{user.status}</TableCell>
                  <TableCell>{EMAILS[user.id]}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CheckboxGroup>
      ),
    },
    {
      name: "Custom cells",
      render: () => (
        <Table aria-label="Team members with status" className="min-w-150">
          <Header />
          <TableBody>
            {USERS.map((user) => (
              <TableRow key={user.id}>
                <TableCell>
                  <div className="flex flex-col">
                    <span className="font-medium">{user.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {EMAILS[user.id]}
                    </span>
                  </div>
                </TableCell>
                <TableCell>{user.role}</TableCell>
                <TableCell>
                  <Badge
                    variant="soft"
                    size="sm"
                    color={STATUS_COLOR[user.status]}
                  >
                    {user.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-end">
                  <Button size="sm" variant="tertiary">
                    Edit
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ),
    },
    {
      name: "Pagination",
      description: "A footer row on the shell, below the body card.",
      render: () => (
        <Table aria-label="Table with pagination" className="min-w-150">
          <Header />
          <TableBody>
            {USERS.map((user) => (
              <TableRow key={user.id}>
                <TableCell>{user.name}</TableCell>
                <TableCell>{user.role}</TableCell>
                <TableCell>{user.status}</TableCell>
                <TableCell>{EMAILS[user.id]}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={4}>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-sm text-muted-foreground">
                    1 to 4 of 8 results
                  </span>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" disabled>
                      <ChevronLeftIcon />
                      Prev
                    </Button>
                    <Button size="icon-sm" variant="tertiary">
                      1
                    </Button>
                    <Button size="icon-sm" variant="ghost">
                      2
                    </Button>
                    <Button size="sm" variant="ghost">
                      Next
                      <ChevronRightIcon />
                    </Button>
                  </div>
                </div>
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      ),
    },
    {
      name: "Empty state",
      render: () => (
        <Table aria-label="Empty table" className="min-w-150">
          <Header />
          <TableBody>
            <TableRow>
              <TableCell colSpan={4} className="h-40">
                <div className="flex flex-col items-center justify-center gap-4 text-center">
                  <InboxIcon
                    aria-hidden="true"
                    className="size-6 text-muted-foreground"
                  />
                  <span className="text-sm text-muted-foreground">
                    No results found
                  </span>
                </div>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      ),
    },
    {
      name: "With caption",
      render: () => (
        <Table aria-label="Team members" className="min-w-150">
          <TableCaption>A list of your team members.</TableCaption>
          <Header />
          <TableBody>
            {USERS.slice(0, 2).map((user) => (
              <TableRow key={user.id}>
                <TableCell>{user.name}</TableCell>
                <TableCell>{user.role}</TableCell>
                <TableCell>{user.status}</TableCell>
                <TableCell>{EMAILS[user.id]}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ),
    },
  ],
};
