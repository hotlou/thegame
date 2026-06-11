import { Card, SubmitButton, Textarea, TextInput } from "@/components/ui";
import { AdminEventSwitcher } from "@/components/admin-event-switcher";
import { getAdminEvent, getAllEvents } from "@/lib/events";
import { getPrisma } from "@/lib/prisma";
import {
  createBonusQuestionAction,
  deleteBonusQuestionAction,
  setCorrectBonusOptionAction,
  toggleBonusQuestionVisibilityAction,
  updateBonusQuestionAction,
} from "@/lib/admin-actions";

export default async function BonusPage({ searchParams }: { searchParams: Promise<{ event?: string }> }) {
  const [{ event: eventSlug }, events] = await Promise.all([searchParams, getAllEvents()]);
  const event = await getAdminEvent(eventSlug);
  if (!event)
    return (
      <Card>
        <p className="tg-body">No event found.</p>
      </Card>
    );
  const questions = await getPrisma().bonusQuestion.findMany({
    where: { eventId: event.id },
    include: { options: { orderBy: { sortOrder: "asc" } } },
    orderBy: { sortOrder: "asc" },
  });

  return (
    <>
      <AdminEventSwitcher events={events} currentSlug={event.slug} basePath="/admin/bonus" />
      <div className="tg-eyebrow">
        <h2>Bonus Props</h2>
        <span className="meta">{event.name} · {questions.length} questions</span>
      </div>

      <div
        className="tg-grid"
        style={{ gridTemplateColumns: "minmax(280px, 0.7fr) minmax(0, 1.3fr)", gap: 20 }}
      >
        <Card>
          <h1 className="tg-h2">Add bonus prop</h1>
          <p className="tg-body-sm tg-muted" style={{ marginTop: 8 }}>
            This prompt will appear only on entries for <strong>{event.name}</strong>.
          </p>
          <form action={createBonusQuestionAction} style={{ display: "grid", gap: 12, marginTop: 16 }}>
            <input type="hidden" name="eventId" value={event.id} />
            <label className="tg-label">
              Prompt
              <TextInput name="prompt" required style={{ marginTop: 6 }} />
            </label>
            <label className="tg-label">
              Points
              <TextInput name="points" type="number" min={1} required style={{ marginTop: 6 }} />
            </label>
            <label className="tg-label">
              Options, one per line
              <Textarea name="options" required style={{ marginTop: 6 }} />
            </label>
            <div>
              <SubmitButton>Create question</SubmitButton>
            </div>
          </form>
        </Card>

        <Card>
          <h1 className="tg-h2">Edit bonus props</h1>
          <div style={{ marginTop: 16, display: "grid", gap: 18 }}>
            {questions.map((question) => (
              <section
                key={question.id}
                style={{ borderBottom: "1px solid var(--line)", paddingBottom: 16 }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 12 }}>
                  <h2 className="tg-h4" style={{ textTransform: "none", letterSpacing: 0 }}>
                    {question.prompt}
                  </h2>
                  <span className={question.isActive ? "tg-pill tg-pill--accent" : "tg-pill tg-pill--red"}>
                    {question.isActive ? "Visible" : "Hidden"}
                  </span>
                  {question.options.some((option) => option.isCorrect) ? (
                    question.isActive ? (
                      <span className="tg-pill tg-pill--accent">Scoring</span>
                    ) : (
                      <span className="tg-pill tg-pill--red">Hidden props score 0</span>
                    )
                  ) : (
                    <span className="tg-pill tg-pill--red">No correct answer — scores 0</span>
                  )}
                </div>

                <form action={updateBonusQuestionAction} style={{ display: "grid", gap: 10 }}>
                  <input type="hidden" name="eventId" value={event.id} />
                  <input type="hidden" name="questionId" value={question.id} />
                  <label className="tg-label">
                    Prompt
                    <TextInput name="prompt" required defaultValue={question.prompt} style={{ marginTop: 6 }} />
                  </label>
                  <label className="tg-label">
                    Points
                    <TextInput
                      name="points"
                      type="number"
                      min={1}
                      required
                      defaultValue={question.points}
                      style={{ marginTop: 6 }}
                    />
                  </label>
                  <label className="tg-label">
                    Options, one per line
                    <Textarea
                      name="options"
                      required
                      defaultValue={question.options.map((option) => option.label).join("\n")}
                      style={{ marginTop: 6, minHeight: 110 }}
                    />
                  </label>
                  <div>
                    <button type="submit" className="tg-btn tg-btn--sm tg-btn--alt">
                      Save changes
                    </button>
                  </div>
                </form>

                <p className="tg-body-sm tg-muted" style={{ marginTop: 12 }}>
                  Click the correct answer below to score this prop. Entry scores recalculate automatically.
                </p>
                <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {question.options.map((option) => (
                    <form key={option.id} action={setCorrectBonusOptionAction}>
                      <input type="hidden" name="eventId" value={event.id} />
                      <input type="hidden" name="questionId" value={question.id} />
                      <input type="hidden" name="optionId" value={option.id} />
                      <button
                        type="submit"
                        className="focus-ring"
                        style={{
                          borderRadius: 3,
                          padding: "6px 10px",
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: "pointer",
                          background: option.isCorrect ? "var(--accent)" : "var(--panel-strong)",
                          color: option.isCorrect ? "#fff" : "var(--foreground)",
                          border: `1px solid ${option.isCorrect ? "var(--accent)" : "var(--line)"}`,
                        }}
                      >
                        {option.label}
                      </button>
                    </form>
                  ))}
                </div>

                <div style={{ marginTop: 12, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
                  <form action={toggleBonusQuestionVisibilityAction}>
                    <input type="hidden" name="eventId" value={event.id} />
                    <input type="hidden" name="questionId" value={question.id} />
                    <input type="hidden" name="isActive" value={question.isActive ? "false" : "true"} />
                    <button type="submit" className="tg-btn tg-btn--sm tg-btn--alt">
                      {question.isActive ? "Hide" : "Show"}
                    </button>
                  </form>

                  <form action={deleteBonusQuestionAction} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                    <input type="hidden" name="eventId" value={event.id} />
                    <input type="hidden" name="questionId" value={question.id} />
                    <label className="tg-body-sm tg-muted" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <input type="checkbox" name="confirmDelete" required />
                      Confirm delete
                    </label>
                    <button
                      type="submit"
                      className="tg-btn tg-btn--sm"
                      style={{ background: "var(--danger)" }}
                    >
                      Delete
                    </button>
                  </form>
                </div>
              </section>
            ))}
            {questions.length === 0 && <p className="tg-body-sm tg-muted">No bonus props yet.</p>}
          </div>
        </Card>
      </div>
    </>
  );
}
