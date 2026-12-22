import { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { LucideIcon, Plus } from "lucide-react";

export interface HeaderAction {
  label: string;
  onClick: () => void;
  icon?: LucideIcon;
  variant?: "default" | "destructive" | "outline" | "secondary" | "ghost";
  disabled?: boolean;
}

type PageHeaderActionInput = HeaderAction | ReactNode | Array<HeaderAction | ReactNode>;

interface PageHeaderProps {
  title: string;
  description?: string;
  action?: PageHeaderActionInput;
  secondaryAction?: PageHeaderActionInput;
  /** Custom action node(s), kept for pages that need multiple controls. */
  actions?: PageHeaderActionInput;
  children?: ReactNode;
}

function isHeaderAction(value: unknown): value is HeaderAction {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    "label" in value &&
    "onClick" in value
  );
}

function renderHeaderAction(action: HeaderAction, testId: string) {
  const Icon = action.icon ?? Plus;
  return (
    <Button
      onClick={action.onClick}
      variant={action.variant ?? "default"}
      disabled={action.disabled}
      data-testid={testId}
    >
      <Icon className="h-4 w-4 mr-2" />
      {action.label}
    </Button>
  );
}

function renderHeaderActionInput(input: PageHeaderActionInput | undefined, keyPrefix: string): ReactNode {
  if (!input) return null;

  if (Array.isArray(input)) {
    return input.map((item, index) => (
      <span key={`${keyPrefix}-${index}`} className="inline-flex">
        {renderHeaderActionInput(item, `${keyPrefix}-${index}`)}
      </span>
    ));
  }

  if (isHeaderAction(input)) {
    return renderHeaderAction(input, `button-page-${keyPrefix}`);
  }

  return input;
}

export function PageHeader({ title, description, action, secondaryAction, actions, children }: PageHeaderProps) {
  return (
    <div className="page-header flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1">
        <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description && (
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
        {children}
        {renderHeaderActionInput(actions, "actions")}
        {renderHeaderActionInput(secondaryAction, "secondary-action")}
        {renderHeaderActionInput(action, "action")}
      </div>
    </div>
  );
}
