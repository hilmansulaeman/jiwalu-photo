// shadcn/ui new-york-v4 registry (MIT). Scoped adaptations: docs/shadcn-admin-controls.md.
import * as React from "react"
import { cn } from "../../../lib/utils.js"

const Input = React.forwardRef(function Input({
  className,
  type,
  ...props
}, ref) {
  return (
    <input
        ref={ref}
      type={type}
      data-slot="input"
      className={cn(
        "h-9 w-full min-w-0 rounded-md border border-admin-input bg-transparent px-3 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none selection:bg-admin-primary selection:text-admin-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-admin-foreground placeholder:text-admin-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        "focus-visible:border-admin-ring focus-visible:ring-[3px] focus-visible:ring-admin-ring/50",
        "aria-invalid:border-admin-destructive aria-invalid:ring-admin-destructive/20",
        className
      )}
      {...props}
    />
  )
})

export { Input }
