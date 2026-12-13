import {
  BoxIcon,
  ChevronDownIcon,
  ChevronsDownIcon,
  ChevronUpIcon,
  CircleChevronDownIcon,
  CreditCardIcon,
  EarthIcon,
  MinusIcon,
  PlusIcon,
  ReceiptIcon,
  RotateCcwIcon,
  ShoppingBagIcon,
} from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";

const FAQ: { icon: ReactNode; title: string; content: string }[] = [
  {
    icon: <ShoppingBagIcon />,
    title: "How do I place an order?",
    content:
      "Browse our products, add items to your cart, and proceed to checkout. You'll need to provide shipping and payment information to complete your purchase.",
  },
  {
    icon: <ReceiptIcon />,
    title: "Can I modify or cancel my order?",
    content:
      "Yes, you can modify or cancel your order before it's shipped. Once your order is processed, you can't make changes.",
  },
  {
    icon: <CreditCardIcon />,
    title: "What payment methods do you accept?",
    content:
      "We accept all major credit cards, including Visa, Mastercard, and American Express.",
  },
  {
    icon: <BoxIcon />,
    title: "How much does shipping cost?",
    content:
      "Shipping costs vary based on your location and the size of your order. We offer free shipping for orders over $50.",
  },
  {
    icon: <EarthIcon />,
    title: "Do you ship internationally?",
    content:
      "Yes, we ship to most countries. Please check our shipping rates and policies for more information.",
  },
  {
    icon: <RotateCcwIcon />,
    title: "How do I request a refund?",
    content:
      "If you're not satisfied with your purchase, you can request a refund within 30 days of purchase. Please contact our customer support team for assistance.",
  },
];

const GUIDE = [
  {
    id: "getting-started",
    title: "Getting Started",
    content:
      "Learn the basics of HeroUI and how to integrate it into your React project. This section covers installation, setup, and your first component.",
  },
  {
    id: "core-concepts",
    title: "Core Concepts",
    content:
      "Understand the fundamental concepts behind HeroUI, including the compound component pattern, styling with Tailwind CSS, and accessibility features.",
  },
  {
    id: "advanced-usage",
    title: "Advanced Usage",
    content:
      "Explore advanced features like custom variants, theme customization, and integration with other libraries in your React ecosystem.",
  },
  {
    id: "best-practices",
    title: "Best Practices",
    content:
      "Follow our recommended best practices for building performant, accessible, and maintainable applications with HeroUI components.",
  },
];

// The story panel is itself a surface; the HeroUI docs show the surface
// variant on the page background, so these stories recreate that backdrop.
function OnBackground({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-full justify-center rounded-3xl bg-background p-8">
      {children}
    </div>
  );
}

function FaqAccordion({
  items = FAQ,
  ...props
}: ComponentProps<typeof Accordion> & { items?: typeof FAQ }) {
  return (
    <Accordion className="w-full max-w-md" {...props}>
      {items.map((item) => (
        <AccordionItem key={item.title}>
          <AccordionTrigger>
            <span className="me-3 size-4 shrink-0 text-muted-foreground [&_svg]:size-4">
              {item.icon}
            </span>
            {item.title}
          </AccordionTrigger>
          <AccordionContent>{item.content}</AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

function ControlledAccordion() {
  const ids = GUIDE.slice(0, 3).map((item) => item.id);
  const [value, setValue] = useState<string[]>(["getting-started"]);
  const index = value[0] ? ids.indexOf(value[0]) : -1;
  return (
    <div className="w-full max-w-md">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Expanded: <strong>{value.join(", ") || "none"}</strong>
        </p>
        <div className="flex gap-2">
          <Button
            aria-label="Previous item"
            disabled={index <= 0}
            size="icon-sm"
            variant="secondary"
            onClick={() => setValue([ids[index - 1] ?? ""])}
          >
            <ChevronUpIcon />
          </Button>
          <Button
            aria-label="Next item"
            disabled={index >= ids.length - 1}
            size="icon-sm"
            variant="secondary"
            onClick={() => setValue([ids[index + 1] ?? ""])}
          >
            <ChevronDownIcon />
          </Button>
        </div>
      </div>
      <Accordion value={value} onValueChange={setValue}>
        {GUIDE.slice(0, 3).map((item) => (
          <AccordionItem key={item.id} value={item.id}>
            <AccordionTrigger>{item.title}</AccordionTrigger>
            <AccordionContent>{item.content}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  );
}

function CustomIndicatorAccordion() {
  const [value, setValue] = useState<string[]>([]);
  const items = [
    {
      id: "1",
      title: "Using Plus/Minus Icon",
      icon: value.includes("1") ? <MinusIcon /> : <PlusIcon />,
      content:
        "This accordion swaps a plus icon for a minus icon when the item expands.",
    },
    {
      id: "2",
      title: "Using Caret Icon",
      icon: <CircleChevronDownIcon />,
      content:
        "This item uses a caret icon for the indicator. The rotation animation is applied automatically.",
    },
    {
      id: "3",
      title: "Using Arrow Icon",
      icon: <ChevronsDownIcon />,
      content:
        "This item uses an arrow icon. Any icon you pass receives the rotation animation when the item expands.",
    },
  ];
  return (
    <Accordion
      className="w-full max-w-md"
      variant="surface"
      value={value}
      onValueChange={setValue}
    >
      {items.map((item) => (
        <AccordionItem key={item.id} value={item.id}>
          <AccordionTrigger className="**:data-[slot=accordion-trigger-icon]:hidden">
            {item.title}
            <span className="ms-auto size-4 shrink-0 text-muted-foreground transition duration-250 group-aria-expanded/accordion-trigger:-rotate-180 motion-reduce:transition-none [&_svg]:size-4">
              {item.icon}
            </span>
          </AccordionTrigger>
          <AccordionContent>{item.content}</AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

const FAQ_CATEGORIES = [
  {
    title: "General",
    items: FAQ.slice(0, 2),
  },
  {
    title: "Licensing",
    items: [
      {
        icon: null,
        title: "How do I purchase a license?",
        content:
          "You can purchase a license directly from our website. Select the license type that fits your needs and proceed to checkout.",
      },
      {
        icon: null,
        title: "What is the difference between a standard and a pro license?",
        content:
          "A standard license is for personal use or small projects, while a pro license includes commercial use rights and priority support.",
      },
    ],
  },
  {
    title: "Support",
    items: [
      {
        icon: null,
        title: "How do I get support?",
        content:
          "You can reach our support team through the contact form on our website, or email us directly at support@example.com.",
      },
    ],
  },
];

export const stories: StoryFile = {
  description:
    "A collapsible content panel for organizing information in a compact space.",
  stories: [
    {
      name: "Basic",
      render: () => <FaqAccordion />,
    },
    {
      name: "Surface",
      render: () => (
        <OnBackground>
          <FaqAccordion variant="surface" />
        </OnBackground>
      ),
    },
    {
      name: "Without separator",
      render: () => <FaqAccordion hideSeparator items={FAQ.slice(0, 3)} />,
    },
    {
      name: "Multiple expanded",
      render: () => (
        <Accordion multiple className="w-full max-w-md">
          {GUIDE.map((item) => (
            <AccordionItem key={item.id} value={item.id}>
              <AccordionTrigger>{item.title}</AccordionTrigger>
              <AccordionContent>{item.content}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      ),
    },
    {
      name: "Disabled state",
      render: () => (
        <div className="flex w-full flex-col items-center gap-8">
          <div className="w-full max-w-md space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">
              Entire accordion disabled
            </h3>
            <Accordion disabled>
              {["Disabled Item 1", "Disabled Item 2"].map((title) => (
                <AccordionItem key={title}>
                  <AccordionTrigger>{title}</AccordionTrigger>
                  <AccordionContent>
                    This content cannot be accessed when the accordion is
                    disabled.
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
          <div className="w-full max-w-md space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">
              Individual items disabled
            </h3>
            <Accordion>
              <AccordionItem>
                <AccordionTrigger>Active Item</AccordionTrigger>
                <AccordionContent>
                  This item is active and can be toggled normally.
                </AccordionContent>
              </AccordionItem>
              <AccordionItem disabled>
                <AccordionTrigger>Disabled Item</AccordionTrigger>
                <AccordionContent>
                  This content cannot be accessed when the item is disabled.
                </AccordionContent>
              </AccordionItem>
              <AccordionItem>
                <AccordionTrigger>Another Active Item</AccordionTrigger>
                <AccordionContent>
                  This item is also active and can be toggled.
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </div>
        </div>
      ),
    },
    {
      name: "Controlled",
      render: ControlledAccordion,
    },
    {
      name: "Custom indicator",
      render: () => (
        <OnBackground>
          <CustomIndicatorAccordion />
        </OnBackground>
      ),
    },
    {
      name: "FAQ layout",
      layout: "padded",
      render: () => (
        <div className="flex w-full flex-col gap-6 rounded-3xl bg-background p-6">
          <div className="flex flex-col gap-1">
            <h2 className="text-2xl font-bold">Frequently Asked Questions</h2>
            <p className="mb-4 text-lg font-medium text-muted-foreground">
              Everything you need to know about licensing and usage.
            </p>
          </div>
          {FAQ_CATEGORIES.map((category) => (
            <div key={category.title}>
              <p className="mb-2 font-medium text-muted-foreground">
                {category.title}
              </p>
              <Accordion variant="surface">
                {category.items.map((item) => (
                  <AccordionItem key={item.title}>
                    <AccordionTrigger>{item.title}</AccordionTrigger>
                    <AccordionContent>{item.content}</AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>
          ))}
        </div>
      ),
    },
  ],
};
