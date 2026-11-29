"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

export function SubmitButton({
  children,
  disabled,
  pendingText = "Enviando…",
  ...props
}: ComponentProps<"button"> & { pendingText?: string }) {
  const status = useFormStatus();
  const active = status.pending &&
    (!props.name || status.data.get(props.name) === props.value);

  return (
    <button {...props} disabled={disabled || status.pending} aria-busy={active || undefined}>
      {active ? pendingText : children}
    </button>
  );
}
