// shadcn/ui new-york-v4 registry (MIT). Scoped adaptations: docs/shadcn-admin-controls.md.
import * as React from "react"
import { cva } from "class-variance-authority";
import { cn } from "../../../lib/utils.js"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:border-admin-ring focus-visible:ring-[3px] focus-visible:ring-admin-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-admin-destructive aria-invalid:ring-admin-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-admin-primary text-admin-primary-foreground hover:bg-admin-primary/90",
        destructive:
          "bg-admin-destructive text-admin-destructive-foreground hover:bg-admin-destructive/90 focus-visible:ring-admin-destructive/20",
        outline:
          "border bg-admin-background shadow-xs hover:bg-admin-accent hover:text-admin-accent-foreground",
        secondary:
          "bg-admin-secondary text-admin-secondary-foreground hover:bg-admin-secondary/80",
        ghost:
          "hover:bg-admin-accent hover:text-admin-accent-foreground",
        link: "text-admin-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2 has-[>svg]:px-3",
        xs: "h-6 gap-1 rounded-md px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5",
        lg: "h-10 rounded-md px-6 has-[>svg]:px-4",
        icon: "size-9",
        "icon-xs": "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef(function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}, ref) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
        ref={ref}
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
})

export { Button, buttonVariants }
