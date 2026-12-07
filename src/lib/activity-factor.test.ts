import { describe, it, expect } from "vitest";
import {
  countTrainingDays,
  sessionsPerWeekFrom,
  activityFactorFor,
  activityLabelFor,
} from "./activity-factor";

// Sessões de um mesmo dia gravam várias linhas (ficha + cardios) no mesmo horário.
const mesmaHora = "2026-12-05T14:11:00.000Z"; // 11:11 em SP

describe("countTrainingDays", () => {
  it("conta 1 dia para 5 linhas do mesmo treino", () => {
    const rows = Array.from({ length: 5 }, () => ({ completed_at: mesmaHora }));
    expect(countTrainingDays(rows)).toBe(1);
  });

  it("conta dias distintos, não linhas", () => {
    const rows = [
      { completed_at: "2026-12-01T12:11:00.000Z" },
      { completed_at: "2026-12-01T12:11:00.000Z" },
      { completed_at: "2026-12-02T09:47:00.000Z" },
    ];
    expect(countTrainingDays(rows)).toBe(2);
  });

  it("usa a data civil de São Paulo (23h de SP ainda é o mesmo dia)", () => {
    // 2026-12-07T02:30Z = 2026-12-06 23:30 em SP
    const rows = [
      { completed_at: "2026-12-06T12:00:00.000Z" },
      { completed_at: "2026-12-07T02:30:00.000Z" },
    ];
    expect(countTrainingDays(rows)).toBe(1);
  });

  it("ignora linhas sem data ou com data inválida", () => {
    const rows = [
      { completed_at: null },
      { completed_at: "lixo" },
      { completed_at: "2026-12-03T12:00:00.000Z" },
    ];
    expect(countTrainingDays(rows)).toBe(1);
  });

  it("lista vazia ou nula retorna 0", () => {
    expect(countTrainingDays([])).toBe(0);
    expect(countTrainingDays(null)).toBe(0);
    expect(countTrainingDays(undefined)).toBe(0);
  });
});

describe("sessionsPerWeekFrom", () => {
  it("17 dias em 28 dias => 4,25 por semana (caso real da Sílvia)", () => {
    // 17 dias distintos, 5 linhas cada = 85 linhas (o contador antigo daria 21,25)
    const rows: { completed_at: string }[] = [];
    for (let i = 0; i < 17; i++) {
      const dia = String(9 + i).padStart(2, "0");
      for (let j = 0; j < 5; j++) rows.push({ completed_at: `2026-11-${dia}T12:00:00.000Z` });
    }
    expect(rows.length).toBe(85);
    expect(sessionsPerWeekFrom(rows)).toBeCloseTo(4.25, 5);
    // Exatamente o caso de uma pessoa que treina 5x/semana com todas as linhas:
    const cincoPorSemana = Array.from({ length: 20 }, (_, i) => {
      const dia = String(1 + (i % 28) + 1).padStart(2, "0");
      return { completed_at: `2026-11-${dia}T12:00:00.000Z` };
    });
    expect(sessionsPerWeekFrom(cincoPorSemana)).toBeCloseTo(5, 5);
  });

  it("20 dias distintos = 5,0 por semana", () => {
    const rows: { completed_at: string }[] = [];
    // 20 dias corridos a partir de 09/11/2026, 5 linhas cada (ficha + 4 cardios)
    const base = Date.UTC(2026, 10, 9);
    for (let i = 0; i < 20; i++) {
      const d = new Date(base + i * 86400000).toISOString().slice(0, 10);
      for (let j = 0; j < 5; j++) rows.push({ completed_at: `${d}T12:00:00.000Z` });
    }
    expect(rows.length).toBe(100);
    expect(sessionsPerWeekFrom(rows)).toBeCloseTo(5, 5);
  });
});

describe("activityFactorFor", () => {
  it("respeita as faixas", () => {
    expect(activityFactorFor(0)).toBe(1.2);
    expect(activityFactorFor(0.9)).toBe(1.2);
    expect(activityFactorFor(1)).toBe(1.375);
    expect(activityFactorFor(2.9)).toBe(1.375);
    expect(activityFactorFor(3)).toBe(1.55);
    expect(activityFactorFor(4.25)).toBe(1.55);
    expect(activityFactorFor(4.9)).toBe(1.55);
    expect(activityFactorFor(5)).toBe(1.725);
    expect(activityFactorFor(20.8)).toBe(1.725);
  });
});

describe("activityLabelFor", () => {
  it("devolve rótulo coerente com o fator", () => {
    expect(activityLabelFor(1.725)).toContain("Muito Ativo");
    expect(activityLabelFor(1.55)).toContain("Moderadamente");
    expect(activityLabelFor(1.375)).toContain("Levemente");
    expect(activityLabelFor(1.2)).toContain("Sedentário");
  });
});
