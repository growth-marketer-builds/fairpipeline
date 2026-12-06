// Outcome words in other languages: a German or Spanish export must not turn every won deal into an open one.
import { describe, expect, it } from "vitest";
import { readOutcome } from "../src/csv/history.js";

describe("outcome words in other languages", () => {
  it("reads won and lost in a status column", () => {
    for (const w of [
      "Gewonnen",
      "Ganado",
      "Gagné",
      "gagne",
      "Ganho",
      "Vinto",
      "Ja",
      "Sí",
      "Oui",
    ])
      expect(readOutcome(w, "")).toBe("won");
    for (const w of [
      "Verloren",
      "Perdido",
      "Perdu",
      "Perso",
      "Nein",
      "Não",
      "Nee",
    ])
      expect(readOutcome(w, "")).toBe("lost");
  });

  it("reads them in a stage name", () => {
    expect(readOutcome("", "Abgeschlossen - Gewonnen")).toBe("won");
    expect(readOutcome("", "Cerrado ganado")).toBe("won");
    expect(readOutcome("", "Fermé perdu")).toBe("lost");
    expect(readOutcome("", "Verhandlung")).toBe("open");
  });

  it("keeps the English words working", () => {
    expect(readOutcome("Closed Won", "")).toBe("won");
    expect(readOutcome("", "Closed Lost")).toBe("lost");
    expect(readOutcome("", "Proposal")).toBe("open");
  });
});
