import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { Card, PageShell, Select, SubmitButton, TextInput } from "@/components/ui";
import { EntryForm, EntryFormErrors } from "@/components/entry-form";
import { EntryScoreCard } from "@/components/entry-score-card";
import { SiteNav } from "@/components/site-nav";
import { TeamPicker } from "@/components/team-picker";
import { AdRail } from "@/components/ad-slot";
import { getPrisma } from "@/lib/prisma";
import { entryIsLocked } from "@/lib/events";
import { saveEntryAction } from "@/lib/entry-actions";
import { buildNextGameMap } from "@/lib/next-game";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const event = await getPrisma().event.findUnique({
    where: { slug },
    select: { name: true },
  });
  if (!event) return { title: "Entry" };
  return {
    title: `My entry — ${event.name}`,
    description: `Make and edit your picks for ${event.name} on TheGame.`,
    robots: { index: false, follow: false },
    alternates: { canonical: `/events/${slug}/entry` },
  };
}

export default async function EntryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const [{ slug }, query, session] = await Promise.all([params, searchParams, auth()]);
  const event = await getPrisma().event.findUnique({
    where: { slug },
    include: {
      teams: { include: { division: true }, orderBy: [{ division: { sortOrder: "asc" } }, { seed: "asc" }] },
      bonusQuestions: {
        where: { isActive: true },
        include: { options: { orderBy: { sortOrder: "asc" } } },
        orderBy: { sortOrder: "asc" },
      },
    },
  });
  if (!event) notFound();

  if (!session?.user) {
    return (
      <PageShell>
        <SiteNav eventSlug={slug} />
        <Card>
          <h1 className="tg-h2">Sign in to make your picks</h1>
          <p className="tg-body-sm tg-muted" style={{ marginTop: 8 }}>
            Entries are tied to one email address so you can edit until lock.
          </p>
        </Card>
      </PageShell>
    );
  }

  const locked = entryIsLocked(event);
  const entry = await getPrisma().entry.findUnique({
    where: { eventId_userId: { eventId: event.id, userId: session.user.id } },
    include: {
      score: true,
      picks: {
        include: {
          team: {
            include: {
              division: true,
              scores: { where: { eventId: event.id } },
            },
          },
        },
      },
      bonusAnswers: { include: { question: true, option: true } },
    },
  });
  const pickBySlot = new Map(entry?.picks.map((pick) => [pick.slot, pick.teamId]) ?? []);
  const answerByQuestion = new Map(entry?.bonusAnswers.map((answer) => [answer.questionId, answer.optionId]) ?? []);
  const action = saveEntryAction.bind(null, slug);

  const nextGameByTeamId = entry
    ? buildNextGameMap(
        entry.picks.map((pick) => pick.team.id),
        await getPrisma().game.findMany({
          where: {
            eventId: event.id,
            OR: [
              { team1Id: { in: entry.picks.map((pick) => pick.team.id) } },
              { team2Id: { in: entry.picks.map((pick) => pick.team.id) } },
            ],
          },
          include: { team1: true, team2: true },
        }),
      )
    : undefined;

  return (
    <PageShell>
      <SiteNav eventSlug={slug} />

      <div className="tg-eyebrow">
        <h2>Your Card</h2>
        <span className="meta">{event.name}</span>
      </div>

      <div style={{ marginBottom: 20 }}>
        <h1 className="tg-h1">My entry</h1>
        <p className="tg-body tg-muted" style={{ marginTop: 8 }}>
          {locked ? `Entries are locked for ${event.name}.` : `You can edit this ${event.name} entry until the event locks.`}
        </p>
      </div>

      <EntryForm action={action}>
        <Card>
          <div style={{ display: "grid", gap: 16 }}>
            <label className="tg-label">
              Display name
              <TextInput
                name="displayName"
                defaultValue={entry?.displayName ?? session.user.name ?? ""}
                required
                disabled={locked}
                style={{ marginTop: 6 }}
              />
            </label>

            <TeamPicker
              disabled={locked}
              teams={event.teams}
              slots={[
                {
                  name: "B1",
                  label: "Favorites pick",
                  helper: "Seeds 1–5. Pick one team.",
                  bucket: 1,
                  value: pickBySlot.get("B1"),
                },
                {
                  name: "B2A",
                  label: "Contenders pick A",
                  helper: "Seeds 6–12. Pick the first of two teams.",
                  bucket: 2,
                  value: pickBySlot.get("B2A"),
                },
                {
                  name: "B2B",
                  label: "Contenders pick B",
                  helper: "Seeds 6–12. Pick the second of two teams.",
                  bucket: 2,
                  value: pickBySlot.get("B2B"),
                },
                {
                  name: "B3",
                  label: "Underdogs pick",
                  helper: "Seeds 13–20. Pick one team.",
                  bucket: 3,
                  value: pickBySlot.get("B3"),
                },
                {
                  name: "BONUS",
                  label: "Designated bonus team",
                  helper: "Multiplier: Favorites 1x · Contenders 1.3x · Underdogs 2x. No duplicate teams.",
                  bucket: "ANY",
                  value: pickBySlot.get("BONUS"),
                },
              ]}
            />
          </div>
        </Card>

        <Card>
          <h2 className="tg-h4">Bonus questions</h2>
          <div style={{ display: "grid", gap: 16, marginTop: 16 }}>
            {event.bonusQuestions.length === 0 && (
              <p className="tg-body-sm tg-muted">No bonus props are open yet.</p>
            )}
            {event.bonusQuestions.map((question) => (
              <label key={question.id} className="tg-label">
                {question.prompt}
                <span className="tg-muted" style={{ marginLeft: 8, fontSize: 12, fontWeight: 400 }}>
                  {question.points} pts
                </span>
                <Select
                  name={`bonus_${question.id}`}
                  defaultValue={answerByQuestion.get(question.id) ?? ""}
                  disabled={locked}
                  style={{ marginTop: 6 }}
                >
                  <option value="">Choose an answer</option>
                  {question.options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </label>
            ))}
            {!locked && (
              <div style={{ display: "grid", gap: 10 }}>
                <SubmitButton>Save entry</SubmitButton>
                {query.saved && (
                  <p role="status" className="tg-entry-success tg-body-sm">
                    Entry saved.
                  </p>
                )}
                <EntryFormErrors />
              </div>
            )}
          </div>
        </Card>
      </EntryForm>

      {entry && (
        <Card style={{ marginTop: 24 }}>
          <EntryScoreCard entry={entry} eventSlug={slug} nextGameByTeamId={nextGameByTeamId} timeZone={event.timeZone} />
        </Card>
      )}

      <AdRail />
    </PageShell>
  );
}
