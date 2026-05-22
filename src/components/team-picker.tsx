"use client";

import { useMemo, useState } from "react";
import { bonusMultiplierForBucket, bucketName } from "@/lib/rules";

type Team = {
  id: string;
  name: string;
  seed: number;
  bucket: number;
  division: { gender: string };
};

type Slot = {
  name: string;
  label: string;
  helper: string;
  bucket: number | "ANY";
  value?: string;
};

export function TeamPicker({
  slots,
  teams,
  disabled,
}: {
  slots: Slot[];
  teams: Team[];
  disabled?: boolean;
}) {
  const [openSlot, setOpenSlot] = useState(slots[0]?.name ?? "");
  const [selected, setSelected] = useState<Record<string, string>>(
    Object.fromEntries(slots.map((slot) => [slot.name, slot.value ?? ""])),
  );
  const teamById = useMemo(() => new Map(teams.map((team) => [team.id, team])), [teams]);
  const selectedSlotByTeamId = useMemo(
    () =>
      new Map(
        slots.flatMap((slot) => {
          const teamId = selected[slot.name];
          return teamId ? [[teamId, slot]] : [];
        }),
      ),
    [selected, slots],
  );

  function choose(slotName: string, teamId: string) {
    setSelected((current) => ({
      ...current,
      [slotName]: current[slotName] === teamId ? "" : teamId,
    }));
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div
        className="tg-body-sm"
        style={{
          border: "1px solid var(--line)",
          borderRadius: 4,
          background: "var(--panel-strong)",
          padding: 12,
        }}
      >
        <strong>Picking rules:</strong>{" "}
        {"choose at least 2 men's teams and at least 2 women's teams across your five picks. "}
        A team can only be picked once.
      </div>

      {slots.map((slot) => {
        const selectedTeam = selected[slot.name] ? teamById.get(selected[slot.name]) : null;
        const slotTeams = teams.filter((team) => slot.bucket === "ANY" || team.bucket === slot.bucket);
        const isOpen = openSlot === slot.name;

        return (
          <section
            key={slot.name}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 4,
              background: "var(--panel-strong)",
            }}
          >
            <input type="hidden" name={slot.name} value={selected[slot.name] ?? ""} />
            <button
              type="button"
              disabled={disabled}
              onClick={() => setOpenSlot(isOpen ? "" : slot.name)}
              className="focus-ring"
              style={{
                display: "flex",
                width: "100%",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                background: "transparent",
                border: 0,
                padding: "12px 16px",
                textAlign: "left",
                cursor: disabled ? "not-allowed" : "pointer",
                opacity: disabled ? 0.7 : 1,
              }}
            >
              <span>
                <span className="tg-h4" style={{ display: "block" }}>
                  {slot.label}
                </span>
                <span className="tg-body-sm tg-muted" style={{ display: "block", marginTop: 2, textTransform: "none", letterSpacing: 0 }}>
                  {selectedTeam
                    ? `${selectedTeam.seed}. ${selectedTeam.name} (${selectedTeam.division.gender === "MENS" ? "M" : "W"}, ${bucketName(selectedTeam.bucket)}${slot.bucket === "ANY" ? ` · ${bonusMultiplierForBucket(selectedTeam.bucket)}x bonus` : ""})`
                    : slot.helper}
                </span>
              </span>
              <span className="tg-pill">{isOpen ? "Close" : "Choose"}</span>
            </button>

            {isOpen && !disabled && (
              <div
                style={{
                  display: "grid",
                  gap: 16,
                  borderTop: "1px solid var(--line)",
                  padding: 16,
                  gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                }}
              >
                <TeamColumn
                  title="Men"
                  teams={slotTeams.filter((team) => team.division.gender === "MENS")}
                  slotName={slot.name}
                  selectedTeamId={selected[slot.name] ?? ""}
                  selectedSlotByTeamId={selectedSlotByTeamId}
                  onChoose={(teamId) => choose(slot.name, teamId)}
                  showMultiplier={slot.bucket === "ANY"}
                />
                <TeamColumn
                  title="Women"
                  teams={slotTeams.filter((team) => team.division.gender === "WOMENS")}
                  slotName={slot.name}
                  selectedTeamId={selected[slot.name] ?? ""}
                  selectedSlotByTeamId={selectedSlotByTeamId}
                  onChoose={(teamId) => choose(slot.name, teamId)}
                  showMultiplier={slot.bucket === "ANY"}
                />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}


function TeamColumn({
  title,
  teams,
  slotName,
  selectedTeamId,
  selectedSlotByTeamId,
  onChoose,
  showMultiplier = false,
}: {
  title: string;
  teams: Team[];
  slotName: string;
  selectedTeamId: string;
  selectedSlotByTeamId: Map<string, Slot>;
  onChoose: (teamId: string) => void;
  showMultiplier?: boolean;
}) {
  return (
    <div>
      <h3
        style={{
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          color: "var(--secondary)",
          marginBottom: 8,
        }}
      >
        {title}
      </h3>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {teams.map((team) => {
          const selected = selectedTeamId === team.id;
          const selectedInSlot = selectedSlotByTeamId.get(team.id);
          const disabledReason =
            selectedInSlot && selectedInSlot.name !== slotName
              ? `already chosen in ${bucketName(team.bucket)}`
              : "";
          return (
            <span key={team.id} title={disabledReason || undefined} style={{ display: "inline-flex" }}>
              <button
                type="button"
                disabled={!!disabledReason}
                onClick={() => onChoose(team.id)}
                className="focus-ring"
                aria-label={disabledReason ? `${team.name}, ${disabledReason}` : team.name}
                style={{
                  borderRadius: 3,
                  padding: "6px 10px",
                  fontSize: 13,
                  cursor: disabledReason ? "not-allowed" : "pointer",
                  background: selected ? "var(--accent)" : "var(--panel-strong)",
                  color: selected ? "#fff" : disabledReason ? "var(--muted)" : "var(--foreground)",
                  border: `1px solid ${selected ? "var(--accent)" : "var(--line)"}`,
                  fontWeight: 600,
                  opacity: disabledReason ? 0.55 : 1,
                }}
              >
                <span style={{ fontFamily: "var(--font-mono)", marginRight: 6, opacity: 0.8 }}>
                  {team.seed}.
                </span>
                {team.name}
                {showMultiplier && (
                  <span
                    style={{
                      marginLeft: 6,
                      fontFamily: "var(--font-mono)",
                      fontSize: 11,
                      opacity: 0.85,
                    }}
                  >
                    {bonusMultiplierForBucket(team.bucket)}x
                  </span>
                )}
              </button>
            </span>
          );
        })}
      </div>
    </div>
  );
}
