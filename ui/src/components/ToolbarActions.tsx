import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const ToolbarActionsContext = createContext<HTMLElement | null>(null);

export default function ToolbarActions({ children }: { children: ReactNode }) {
  const target = useContext(ToolbarActionsContext);
  return target ? createPortal(children, target) : null;
}
