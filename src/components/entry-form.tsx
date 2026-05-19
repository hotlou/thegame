"use client";

import { createContext, useActionState, useContext } from "react";
import type { EntryFormState } from "@/lib/entry-actions";

const initialEntryFormState: EntryFormState = {
  errors: [],
};

const EntryFormStateContext = createContext<EntryFormState>(initialEntryFormState);

export function EntryForm({
  action,
  children,
}: {
  action: (state: EntryFormState, formData: FormData) => Promise<EntryFormState>;
  children: React.ReactNode;
}) {
  const [state, formAction] = useActionState(action, initialEntryFormState);

  return (
    <EntryFormStateContext.Provider value={state}>
      <form action={formAction} className="tg-grid tg-grid--entry">
        {children}
      </form>
    </EntryFormStateContext.Provider>
  );
}

export function EntryFormErrors() {
  const { errors } = useContext(EntryFormStateContext);
  if (errors.length === 0) return null;

  return (
    <div key={errors.join("|")} role="alert" className="tg-entry-error">
      <p className="tg-body-sm" style={{ fontWeight: 700 }}>
        Please fix these entry details:
      </p>
      <ul className="tg-body-sm" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
        {errors.map((error) => (
          <li key={error}>{error}</li>
        ))}
      </ul>
    </div>
  );
}
