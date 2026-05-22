import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getPrisma } from "@/lib/prisma";
import { importDivisionFromUrl } from "@/lib/results-importer";
import { recalculateEventScores } from "@/lib/score-service";
import { snapshotEntryRanksIfStale } from "@/lib/entry-snapshots";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization");
  if (!secret || header !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const windowStart = new Date(now.getTime() - FIVE_DAYS_MS);

  const events = await getPrisma().event.findMany({
    where: {
      scoringComplete: false,
      startsAt: { gte: windowStart, lte: now },
    },
    include: {
      importSources: { where: { isActive: true } },
    },
  });

  if (events.length === 0) {
    return NextResponse.json({ ran: now.toISOString(), events: [], skipped: "no events in active window" });
  }

  const eventResults = [];
  for (const event of events) {
    const sources = [];
    for (const source of event.importSources) {
      try {
        const summary = await importDivisionFromUrl({
          eventId: event.id,
          divisionId: source.divisionId,
          url: source.sourceUrl,
        });
        sources.push({ sourceUrl: source.sourceUrl, ok: true, summary });
      } catch (error) {
        sources.push({
          sourceUrl: source.sourceUrl,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    if (sources.some((source) => source.ok)) {
      await recalculateEventScores(event.id);
      await snapshotEntryRanksIfStale(event.id);
    }
    eventResults.push({ eventId: event.id, slug: event.slug, sources });
  }

  revalidatePath("/");
  for (const event of events) revalidatePath(`/events/${event.slug}`);

  return NextResponse.json({ ran: now.toISOString(), events: eventResults });
}
