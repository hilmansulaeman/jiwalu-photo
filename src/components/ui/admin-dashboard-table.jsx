// shadcn/ui new-york-v4 Table, adapted for Admin-only use. MIT: see docs/shadcn-dashboard-01.md.
import { cn } from "../../lib/utils.js"

function Table({
  bare = false,
  container,
  className,
  ...props
}) {
  const table = <table data-slot="table" className={cn("w-full caption-bottom text-sm", className)} {...props} />;
  if (bare) return table;
  return <div data-slot="table-container" {...container} className={cn("relative w-full overflow-x-auto", container?.className)}>{table}</div>;
}

function TableHeader({
  className,
  ...props
}) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  )
}

function TableBody({
  className,
  ...props
}) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableRow({
  className,
  ...props
}) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-admin-muted/50 has-aria-expanded:bg-admin-accent data-[state=selected]:bg-admin-accent",
        className
      )}
      {...props}
    />
  )
}

function TableHead({
  className,
  ...props
}) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-admin-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCell({
  as: Element = "td",
  className,
  ...props
}) {
  return (
    <Element
      data-slot="table-cell"
      className={cn(
        "p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
}
