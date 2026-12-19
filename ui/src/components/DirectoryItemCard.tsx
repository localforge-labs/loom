import type { ReactNode } from "react";
import { ChevronRight } from "@/components/ui/icons";
import { Card, CardContent } from "@/components/ui/card";

type DirectoryItemCardProps = {
  title: string;
  description?: ReactNode;
  icon: ReactNode;
  iconClassName?: string;
  badges?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  onOpen?: () => void;
  ariaLabel?: string;
  variant?: "card" | "ghost";
};

export default function DirectoryItemCard({
  title,
  description,
  icon,
  iconClassName,
  badges,
  actions,
  footer,
  onOpen,
  ariaLabel,
  variant = "card",
}: DirectoryItemCardProps) {
  const content = (
    <>
      <div className={`flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted [&>svg]:size-5 ${iconClassName || ""}`}>
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium">{title}</span>
          {badges}
        </div>
        {description != null && (
          <p className="truncate text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {onOpen && (
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      )}
    </>
  );

  if (variant === "ghost") {
    return (
      <div className="group/card flex h-full min-w-0 flex-col rounded-xl transition-colors hover:bg-accent/55 focus-within:bg-accent/40">
        <div className="flex min-w-0 items-center">
          {onOpen ? (
            <button
              type="button"
              onClick={onOpen}
              aria-label={ariaLabel || `Open ${title}`}
              className="group flex h-20 min-w-0 flex-1 items-center gap-3 rounded-xl px-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {content}
            </button>
          ) : (
            <div className="flex h-20 min-w-0 flex-1 items-center gap-3 px-3">{content}</div>
          )}
          {actions && <div className="mr-2 flex shrink-0 items-center gap-1">{actions}</div>}
        </div>
        {footer != null && <div className="px-3 pb-3">{footer}</div>}
      </div>
    );
  }

  return (
    <Card size="sm" className="h-full gap-0 py-0">
      <CardContent className="p-0">
        <div className="flex h-20 items-center gap-3 p-3">
          {onOpen ? (
            <button
              type="button"
              onClick={onOpen}
              aria-label={ariaLabel || `Open ${title}`}
              className="group flex h-full min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {content}
            </button>
          ) : (
            <div className="flex h-full min-w-0 flex-1 items-center gap-3">{content}</div>
          )}
          {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
        </div>
        {footer != null && <div className="border-t border-border px-3 py-2">{footer}</div>}
      </CardContent>
    </Card>
  );
}
