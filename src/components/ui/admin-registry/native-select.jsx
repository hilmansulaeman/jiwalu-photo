// shadcn/ui new-york-v4 registry (MIT). Scoped adaptations: docs/shadcn-admin-controls.md.
import * as React from "react"
import { cn } from "../../../lib/utils.js"
import { ChevronDownIcon } from "lucide-react"

const NativeSelect = React.forwardRef(function NativeSelect({
  className,
  size = "default",
  wrapClassName,
  ...props
}, ref) {
  return (
    <div
      className={cn("group/native-select relative w-fit has-[select:disabled]:opacity-50",wrapClassName)}
      data-slot="native-select-wrapper"
    >
      <select
        ref={ref}
        data-slot="native-select"
        data-size={size}
        className={cn(
          "h-9 w-full min-w-0 appearance-none rounded-md border border-admin-input bg-transparent px-3 py-2 pr-9 text-sm shadow-xs transition-[color,box-shadow] outline-none selection:bg-admin-primary selection:text-admin-primary-foreground placeholder:text-admin-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed data-[size=sm]:h-8 data-[size=sm]:py-1",
          "focus-visible:border-admin-ring focus-visible:ring-[3px] focus-visible:ring-admin-ring/50",
          "aria-invalid:border-admin-destructive aria-invalid:ring-admin-destructive/20",
          className
        )}
        {...props}
      />
      <ChevronDownIcon
        className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-admin-muted-foreground opacity-50 select-none"
        aria-hidden="true"
        data-slot="native-select-icon"
      />
    </div>
  )
})

function NativeSelectOption({
  className,
  ...props
}) {
  return (
    <option
      data-slot="native-select-option"
      className={cn("bg-[Canvas] text-[CanvasText]", className)}
      {...props}
    />
  )
}

function NativeSelectOptGroup({
  className,
  ...props
}) {
  return (
    <optgroup
      data-slot="native-select-optgroup"
      className={cn("bg-[Canvas] text-[CanvasText]", className)}
      {...props}
    />
  )
}

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption }
