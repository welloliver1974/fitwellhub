import { describe, it, expect } from "vitest";
import {
  normalizeFoodName,
  plausibleBandFor,
  isMacroCoherent,
  isPlausibleReference,
  pickHistoryCandidate,
  reconcileCalories,
  macrosToCalories,
  type FoodRef,
} from "./food-match";

const ref = (
  over: Partial<FoodRef> & { name: string; created_at?: string },
): FoodRef & { created_at?: string } => ({
  grams: 50,
  calories: 190,
  protein_g: 3,
  carbs_g: 30,
  fat_g: 6,
  ...over,
});

describe("normalizeFoodName", () => {
  it("tira acento, caixa e pontuação", () => {
    expect(normalizeFoodName("Pão Francês sem miolo")).toBe("pao frances sem miolo");
    expect(normalizeFoodName("Trufa de PAÇOCA  Cacau Show")).toBe("trufa de pacoca cacau show");
  });
});

describe("plausibleBandFor", () => {
  it("classifica pipoca, sonho, pão e chocolate em faixas próprias", () => {
    expect(plausibleBandFor("pipoca sem oleo pipoqueira").label).toBe("pipoca");
    expect(plausibleBandFor("mini sonho de padaria").label).toBe("sonho");
    expect(plausibleBandFor("Pão francês sem miolo").label).toBe("pao");
    expect(plausibleBandFor("trufa de paçoca").label).toBe("doce/chocolate");
  });
});

describe("isPlausibleReference — a pipoca gravada a 56 kcal/100 g", () => {
  it("rejeita a linha de pipoca a 56 kcal/100 g", () => {
    const bad = ref({ name: "pipoca sem oleo pipoqueira", grams: 50, calories: 28, protein_g: 1, carbs_g: 4, fat_g: 1 });
    expect(isPlausibleReference(bad)).toBe(false);
  });

  it("aceita pipoca a 385 kcal/100 g", () => {
    const good = ref({ name: "pipoca estourada a ar", grams: 45, calories: 173, protein_g: 5.6, carbs_g: 35, fat_g: 2 });
    expect(isPlausibleReference(good)).toBe(true);
  });

  it("rejeita pão francês a 82 kcal/100 g e aceita a 303", () => {
    expect(
      isPlausibleReference(ref({ name: "Pão Francês sem miolo", grams: 60, calories: 49, protein_g: 1.6, carbs_g: 9.3, fat_g: 0.5 })),
    ).toBe(false);
    expect(
      isPlausibleReference(ref({ name: "casca de pão francês sem miolo", grams: 30, calories: 91, protein_g: 2.5, carbs_g: 17.7, fat_g: 0.9 })),
    ).toBe(true);
  });

  it("rejeita mini sonho a 225 kcal/100 g e aceita o de 340", () => {
    expect(
      isPlausibleReference(ref({ name: "mini sonho 3 unidades", grams: 60, calories: 135, protein_g: 3, carbs_g: 20, fat_g: 5 })),
    ).toBe(false);
    expect(
      isPlausibleReference(ref({ name: "mini sonhos de padaria", grams: 40, calories: 136, protein_g: 2, carbs_g: 20.4, fat_g: 4.1 })),
    ).toBe(true);
  });
});

describe("isMacroCoherent / reconcileCalories", () => {
  it("flagra macros que não fecham com as kcal", () => {
    // 56 kcal com 1P/4C/1G = 29 kcal
    expect(isMacroCoherent(56, 1, 4, 1)).toBe(false);
    // 173 kcal com 5,6P/35C/2G = 174,4
    expect(isMacroCoherent(173, 5.6, 35, 2)).toBe(true);
  });

  it("recalcula a kcal quando as macros divergem além da tolerância", () => {
    // 56 kcal declaradas contra 29 kcal das macros (1P/4C/1G)
    expect(reconcileCalories(56, 1, 4, 1)).toBe(29);
    expect(macrosToCalories(1, 4, 1)).toBe(29);
  });

  it("aceita diferença pequena (tolerância de 25 kcal)", () => {
    expect(reconcileCalories(25, 0.9, 3.6, 0.9)).toBe(25);
  });

  it("mantém a kcal quando não há macros", () => {
    expect(reconcileCalories(100, 0, 0, 0)).toBe(100);
  });
});

describe("pickHistoryCandidate", () => {
  const rows = [
    ref({ name: "pipoca sem oleo pipoqueira", grams: 50, calories: 28, protein_g: 1, carbs_g: 4, fat_g: 1, created_at: "2026-11-16T00:00:00Z" }),
    ref({ name: "pipoca estourada a ar 45 g", grams: 45, calories: 173, protein_g: 5.6, carbs_g: 35, fat_g: 2, created_at: "2026-12-21T01:00:00Z" }),
  ];

  it("ignora a linha implausível e escolhe a boa quando o nome é compatível", () => {
    const pick = pickHistoryCandidate(rows, "pipoca");
    expect(pick?.calories).toBe(173);
  });

  it("não inventa: nome que não casa com nenhuma linha boa devolve null", () => {
    // "pipoca sem óleo pipoqueira" só casa com a linha velha implausível; a boa
    // tem outro nome. Em vez de herdar a densidade errada, cai para a próxima camada.
    const pick = pickHistoryCandidate(rows, "pipoca sem óleo pipoqueira");
    expect(pick).toBeNull();
  });

  it("prefere nome idêntico quando existe", () => {
    const pick = pickHistoryCandidate(
      [
        ref({ name: "pão francês com parmesão", grams: 45, calories: 148, protein_g: 4, carbs_g: 20, fat_g: 6, created_at: "2026-12-06T00:00:00Z" }),
        ref({ name: "Pão francês sem miolo", grams: 60, calories: 182, protein_g: 4.8, carbs_g: 35.2, fat_g: 1.9, created_at: "2026-12-21T01:00:00Z" }),
      ],
      "pão francês sem miolo",
    );
    expect(pick?.calories).toBe(182);
  });

  it("devolve null quando todas as linhas são implausíveis", () => {
    const pick = pickHistoryCandidate([rows[0]], "pipoca");
    expect(pick).toBeNull();
  });
});
