import { ChevronDown, Zap } from "@/components/ui/icons";
import { cn } from "cn";
import { Button } from "./ui/button";

export default function ReasoningDisclosure({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  return (
    <details className={cn("group/reasoning mb-2 w-fit max-w-full text-xs text-muted-foreground", className)}>
      <summary className="group/summary inline-flex w-fit max-w-full cursor-pointer list-none items-center gap-1 rounded-full py-0.5 pr-0.5 pl-1 select-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <Zap className="size-3.5 shrink-0" />
        <span className="px-1 font-medium text-muted-foreground transition-colors group-hover/summary:text-foreground">
          Reasoning
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none text-muted-foreground group-hover/summary:bg-muted group-hover/summary:text-foreground"
        >
          <ChevronDown className="size-3.5 group-open/reasoning:rotate-180" />
        </Button>
      </summary>
      <div className="mt-2 min-w-0 whitespace-pre-wrap break-words leading-relaxed text-foreground">{text}</div>
    </details>
  );
}
