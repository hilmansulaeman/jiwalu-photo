// Admin adaptation of the shadcn new-york tabs pattern, with Radix keyboard semantics.
import { Tabs as Primitive } from 'radix-ui';

export function AdminTabs({ children,...props }) {
  return <Primitive.Root className="admin-business-tabs" activationMode="manual" {...props}>{children}</Primitive.Root>;
}
export function AdminTabsList({ children,...props }) {
  return <Primitive.List className="admin-business-tabs-list" {...props}>{children}</Primitive.List>;
}
export function AdminTab({ children,...props }) {
  return <Primitive.Trigger className="admin-business-tab" {...props}>{children}</Primitive.Trigger>;
}
export function AdminTabPanel({ children,...props }) {
  return <Primitive.Content className="admin-business-tab-panel" forceMount {...props}>{children}</Primitive.Content>;
}
