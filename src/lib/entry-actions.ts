"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/authz";
import { getPrisma } from "@/lib/prisma";
import { entryIsLocked } from "@/lib/events";
import { allPickSlots, regularSlots, validateEntrySelection, type PickSlot } from "@/lib/rules";
import { recalculateEventScores } from "@/lib/score-service";

export type EntryFormState = {
  errors: string[];
};

function formError(errors: string[]): EntryFormState {
  return { errors };
}

export async function saveEntryAction(
  slug: string,
  _previousState: EntryFormState,
  formData: FormData,
): Promise<EntryFormState> {
  const session = await requireUser();
  const prisma = getPrisma();
  const event = await prisma.event.findUnique({
    where: { slug },
    include: {
      teams: { include: { division: true } },
      bonusQuestions: { where: { isActive: true }, include: { options: true } },
    },
  });

  if (!event) return formError(["This event could not be found."]);
  if (entryIsLocked(event)) return formError([`Entries are locked for ${event.name}.`]);

  const picks = Object.fromEntries(
    allPickSlots.map((slot) => [slot, String(formData.get(slot) ?? "")]),
  ) as Record<PickSlot, string>;

  const bonusAnswers: Record<string, string> = {};
  for (const question of event.bonusQuestions) {
    const value = String(formData.get(`bonus_${question.id}`) ?? "");
    if (value) bonusAnswers[question.id] = value;
  }

  const errors = [
    ...validateEntrySelection(
      {
        displayName: String(formData.get("displayName") ?? ""),
        picks,
        bonusAnswers,
      },
      event.teams.map((team) => ({
        id: team.id,
        name: team.name,
        seed: team.seed,
        bucket: team.bucket,
        divisionGender: team.division.gender,
      })),
    ),
    ...validateBonusAnswers(bonusAnswers, event.bonusQuestions),
  ];
  if (errors.length) {
    return formError([...new Set(errors)]);
  }

  try {
    const entry = await prisma.entry.upsert({
      where: { eventId_userId: { eventId: event.id, userId: session.user.id } },
      create: {
        eventId: event.id,
        userId: session.user.id,
        displayName: String(formData.get("displayName") ?? ""),
      },
      update: {
        displayName: String(formData.get("displayName") ?? ""),
        submittedAt: new Date(),
      },
    });

    await prisma.entryPick.deleteMany({ where: { entryId: entry.id } });
    await prisma.bonusAnswer.deleteMany({ where: { entryId: entry.id } });

    await prisma.entryPick.createMany({
      data: [
        ...regularSlots.map((slot) => ({
          entryId: entry.id,
          teamId: picks[slot],
          slot,
          kind: "REGULAR" as const,
        })),
        {
          entryId: entry.id,
          teamId: picks.BONUS,
          slot: "BONUS",
          kind: "BONUS" as const,
        },
      ],
    });

    const answers = Object.entries(bonusAnswers).map(([questionId, optionId]) => ({
      entryId: entry.id,
      questionId,
      optionId,
    }));
    if (answers.length) {
      await prisma.bonusAnswer.createMany({ data: answers });
    }

    await recalculateEventScores(event.id);
  } catch (error) {
    console.error("saveEntryAction failed", error);
    return formError(["We could not save your entry. Please check your picks and try again."]);
  }

  revalidatePath(`/events/${slug}`);
  revalidatePath(`/events/${slug}/entry`);
  redirect(`/events/${slug}/entry?saved=1`);
}

function validateBonusAnswers(
  bonusAnswers: Record<string, string>,
  bonusQuestions: Array<{ id: string; options: Array<{ id: string }> }>,
) {
  const errors: string[] = [];
  const optionIdsByQuestion = new Map(
    bonusQuestions.map((question) => [
      question.id,
      new Set(question.options.map((option) => option.id)),
    ]),
  );

  for (const [questionId, optionId] of Object.entries(bonusAnswers)) {
    if (!optionIdsByQuestion.get(questionId)?.has(optionId)) {
      errors.push("Choose a valid answer for each bonus question.");
    }
  }

  return errors;
}
