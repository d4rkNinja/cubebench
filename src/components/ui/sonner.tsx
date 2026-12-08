import { Toaster as Sonner, type ToasterProps } from "sonner";
import {
  CircleCheck,
  CircleX,
  Info,
  LoaderCircle,
  TriangleAlert,
} from "lucide-react";

function Toaster({ className, toastOptions, ...props }: ToasterProps) {
  return (
    <Sonner
      data-slot="sonner"
      className={className}
      icons={{
        success: <CircleCheck className="size-4 text-emerald-400" />,
        info: <Info className="size-4 text-sky-400" />,
        warning: <TriangleAlert className="size-4 text-amber-400" />,
        error: <CircleX className="size-4 text-destructive" />,
        loading: <LoaderCircle className="size-4 animate-spin text-muted-foreground" />,
      }}
      toastOptions={{
        ...toastOptions,
        classNames: {
          toast:
            "group flex items-center gap-2 rounded-md border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md",
          title: "text-sm font-medium",
          description: "text-xs text-muted-foreground",
          actionButton:
            "ml-auto inline-flex h-6 items-center rounded-sm bg-primary px-2 text-xs font-medium text-primary-foreground",
          cancelButton:
            "ml-auto inline-flex h-6 items-center rounded-sm bg-muted px-2 text-xs font-medium text-muted-foreground",
          closeButton:
            "absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full border border-border bg-popover text-muted-foreground",
          icon: "shrink-0",
          ...toastOptions?.classNames,
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
