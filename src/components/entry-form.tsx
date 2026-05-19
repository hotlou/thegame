"use client";

import { useActionState } from "react";
import type { EntryFormState } from "@/lib/entry-actions";

const initialEntryFormState: EntryFormState = {
  errors: [],
};

export function EntryForm({
  action,
  children,
}: {
  action: (state: EntryFormState, formData: FormData) => Promise<EntryFormState>;
  children: React.ReactNode;
}) {
  const [state, formAction] = useActionState(action, initialEntryFormState);

  return (
    <form action={formAction} className="tg-grid tg-grid--entry">
      {state.errors.length > 0 && (
        <div
          role="alert"
          className="tg-card"
          style={{
            gridColumn: "1 / -1",
            borderColor: "var(--danger)",
            background: "#fff",
          }}
        >
          <p className="tg-body-sm" style={{ color: "var(--danger)", fontWeight: 700 }}>
            Please fix these entry details:
          </p>
          <ul className="tg-body-sm" style={{ margin: "8px 0 0", paddingLeft: 18, color: "var(--danger)" }}>
            {state.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}
      {children}
    </form>
  );
}
