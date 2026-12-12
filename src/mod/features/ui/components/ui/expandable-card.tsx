import * as AccordionPrimitive from "@radix-ui/react-accordion";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";

import { Accordion, AccordionContent, AccordionItem } from "@ui/components/ui/accordion";
import { cn } from "@ui/lib/utils";

import "@ui/components/design/design.css";

/**
 * Раздел меню: карточка со значком в янтарной плитке. В открытом разделе плитка заливается,
 * а содержимое появляется по очереди (стили в design.css)
 */
export function ExpandableCard(props: {
  opened?: boolean | undefined;
  title: string;
  /** Короткое пояснение под названием */
  subtitle?: string | undefined;
  /** Метка справа от названия (статус, значение) */
  badge?: React.ReactNode;
  icon?: React.ReactNode;
  children: React.ReactNode;
  titleClassName?: string | undefined;
  contentClassName?: string | undefined;
  className?: string | undefined;
}) {
  const value = useId();
  const contentId = `${value}-content`;
  const [open, setOpen] = useState(props.opened ? value : "");
  const [visited, setVisited] = useState(Boolean(props.opened));

  return (
    <Accordion
      type="single"
      collapsible
      className={cn("ymd-card", props.className)}
      value={open}
      onValueChange={(next) => {
        setOpen(next);
        if (next && !visited) setVisited(true);
      }}
    >
      <AccordionItem value={value} className="group border-b-0">
        <AccordionPrimitive.Header className="flex">
          <AccordionPrimitive.Trigger aria-controls={contentId} className={cn("ymd-card-trigger", props.titleClassName)}>
            <span className="ymd-card-icon" aria-hidden="true">
              {props.icon}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[15.5px] leading-tight font-semibold tracking-tight text-foreground">
                {props.title}
              </span>
              {props.subtitle && <span className="truncate text-[13px] text-muted-foreground">{props.subtitle}</span>}
            </span>
            {props.badge && <span className="ymd-card-badge">{props.badge}</span>}
            <span className="ymd-card-chevron" aria-hidden="true">
              <ChevronDown className="size-[18px]" />
            </span>
          </AccordionPrimitive.Trigger>
        </AccordionPrimitive.Header>
        {visited ? (
          <AccordionContent id={contentId} className={cn("ymd-card-body flex flex-col gap-4 px-3 pt-0.5 pb-4", props.contentClassName)}>
            {props.children}
          </AccordionContent>
        ) : <div id={contentId} hidden />}
      </AccordionItem>
    </Accordion>
  );
}

export default ExpandableCard;
