// shadcn/ui new-york-v4 registry (MIT). Scoped adaptations: docs/shadcn-admin-controls.md.
import * as React from "react"
import { cn } from "../../../lib/utils.js"

const Textarea = React.forwardRef(function Textarea({
  className,
  ...props
}, ref) {
  return (
    <textarea
        ref={ref}
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-md border border-admin-input bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none placeholder:text-admin-muted-foreground focus-visible:border-admin-ring focus-visible:ring-[3px] focus-visible:ring-admin-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-admin-destructive aria-invalid:ring-admin-destructive/20 md:text-sm",
        className
      )}
      {...props}
    />
  )
})

export { Textarea }
