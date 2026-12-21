// Regras de sanidade para casar um alimento com o histórico/biblioteca.
// Sem imports — testável em node.
//
// MOTIVO: a camada "Histórico" de resolveFoodItemWithLibrary pegava a última
// linha de meal_items cujo nome contivesse a busca (`ilike %query%`) e reescalava
// pela grama. Se aquela linha tivesse densidade errada (ex.: pipoca gravada a
// 56 kcal/100 g, ou mini sonho a 225 kcal/100 g), o erro era reciclado para
// sempre em todo lançamento novo com nome parecido. Aqui ficam as travas:
//   - só aceita linha cuja densidade cabe na faixa do tipo de alimento;
//   - só aceita linha cujos macros fecham com as kcal (4P+4C+9F);
//   - prefere nome idêntico (normalizado) e, entre iguais, a mais recente.

export function normalizeFoodName(raw: string): string {
  return (raw ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type FoodBand = { label: string; min: number; max: number };

// Faixas de kcal por 100 g por família de alimento (só para os grupos onde o
// histórico já errou ou onde a confusão é provável). Fora delas, faixa genérica.
const BANDS: Array<{ keywords: string[]; band: FoodBand }> = [
  { keywords: ["pipoca"], band: { label: "pipoca", min: 300, max: 650 } },
  { keywords: ["sonho"], band: { label: "sonho", min: 250, max: 480 } },
  { keywords: ["pao", "bisnaguinha", "baguete"], band: { label: "pao", min: 170, max: 460 } },
  { keywords: ["bolo", "cupcake", "muffin"], band: { label: "bolo", min: 230, max: 600 } },
  { keywords: ["brownie", "torta", "pie", "cheesecake"], band: { label: "doce assado", min: 200, max: 600 } },
  {
    keywords: ["bombom", "trufa", "chocolate", "wafer", "biscoito", "bolacha", "barra", "tablete", "brigadeiro"],
    band: { label: "doce/chocolate", min: 330, max: 680 },
  },
  { keywords: ["sorvete", "gelato", "acai"], band: { label: "sorvete", min: 60, max: 360 } },
  { keywords: ["cerveja", "chopp", "vinho", "refrigerante", "suco", "bebida"], band: { label: "bebida", min: 0, max: 250 } },
];

const DEFAULT_BAND: FoodBand = { label: "genérico", min: 5, max: 950 };

export function plausibleBandFor(name: string): FoodBand {
  const n = normalizeFoodName(name);
  for (const { keywords, band } of BANDS) {
    if (keywords.some((k) => n.includes(k))) return band;
  }
  return DEFAULT_BAND;
}

/** kcal derivadas dos macros (4/4/9). */
export function macrosToCalories(protein_g: number, carbs_g: number, fat_g: number): number {
  return Math.round(protein_g * 4 + carbs_g * 4 + fat_g * 9);
}

/** Macros e kcal fecham? Tolerância de 20% ou 25 kcal, o que for maior. */
export function isMacroCoherent(calories: number, protein_g: number, carbs_g: number, fat_g: number): boolean {
  const fromMacros = protein_g * 4 + carbs_g * 4 + fat_g * 9;
  if (fromMacros <= 0) return false;
  const tol = Math.max(25, 0.2 * Math.max(calories, fromMacros));
  return Math.abs(fromMacros - calories) <= tol;
}

export type FoodRef = {
  name: string;
  grams: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

/**
 * A linha de referência (histórico/biblioteca) é confiável?
 * Rejeita densidade fora da faixa do grupo e macros incoerentes com as kcal.
 */
export function isPlausibleReference(ref: FoodRef): boolean {
  const g = Number(ref.grams);
  const kcal = Number(ref.calories);
  if (!Number.isFinite(g) || g <= 0 || !Number.isFinite(kcal) || kcal < 0) return false;
  const density = (kcal / g) * 100;
  const band = plausibleBandFor(ref.name);
  if (density < band.min || density > band.max) return false;
  const p = Number(ref.protein_g) || 0;
  const c = Number(ref.carbs_g) || 0;
  const f = Number(ref.fat_g) || 0;
  // Sem macros nenhum não dá para checar coerência — aceita só pela densidade.
  if (p + c + f <= 0) return true;
  return isMacroCoherent(kcal, p, c, f);
}

/** Tokens do nome, ignorando conectivos, unidades e números. */
function tokens(name: string): string[] {
  const stop = new Set([
    "de", "da", "do", "com", "e", "a", "o", "em", "no", "na", "por", "cada",
    "g", "gr", "gramas", "kg", "ml", "l", "un", "unidade", "unidades", "kcal", "cal",
  ]);
  return normalizeFoodName(name)
    .split(" ")
    .filter((t) => t.length > 1 && !stop.has(t) && !/^\d+(?:[.,]\d+)?$/.test(t))
    // plural simples: "sonhos" -> "sonho", "ovos" -> "ovo"
    .map((t) => (t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t));
}

/** Marcadores de qualidade: "sem açúcar" não é o mesmo que "com açúcar". */
const MODIFIERS = ["sem", "zero", "light", "desnatado", "integral", "fit", "diet"];

function hasDivergentModifier(queryTokens: string[], candTokens: string[]): boolean {
  return MODIFIERS.some((m) => queryTokens.includes(m) !== candTokens.includes(m));
}

export type HistoryCandidate<T extends FoodRef> = T & { created_at?: string | null };

/**
 * Escolhe a linha de histórico mais confiável para uma busca.
 * 1. descarta linhas implausíveis (isPlausibleReference);
 * 2. se houver linha com nome idêntico (normalizado), fica entre elas (a mais recente);
 * 3. senão, aceita linha cujos tokens do nome contenham a busca ou estejam contidos nela
 *    (evita casar "pipoca" com "pipoca doce cobertura" de outro produto? — ver tokens);
 * 4. empate: mais recente.
 */
export function pickHistoryCandidate<T extends HistoryCandidate<FoodRef>>(
  rows: readonly T[] | null | undefined,
  query: string,
): T | null {
  if (!rows || rows.length === 0) return null;
  const qNorm = normalizeFoodName(query);
  const qTokens = tokens(query);
  if (!qNorm) return null;

  const usable = rows.filter((r) => isPlausibleReference(r));
  if (usable.length === 0) return null;

  const byRecent = [...usable].sort((a, b) =>
    String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")),
  );

  const exact = byRecent.find((r) => normalizeFoodName(r.name) === qNorm);
  if (exact) return exact;

  // Sem nome idêntico: pontua por tokens compartilhados. Exige o núcleo (primeiro
  // token útil: "pipoca", "pao", "sonho") igual, nenhum modificador divergente
  // (sem açúcar ≠ com açúcar) e ao menos metade dos tokens da busca presentes no
  // candidato (ou do candidato na busca). Maior nota vence; empate: mais recente.
  const qHead = qTokens[0];
  if (!qHead) return null;
  let best: T | null = null;
  let bestScore = 0;
  for (const r of byRecent) {
    const rTokens = tokens(r.name);
    if (rTokens[0] !== qHead) continue;
    if (hasDivergentModifier(qTokens, rTokens)) continue;
    const shared = qTokens.filter((t) => rTokens.includes(t)).length;
    const overlap = shared / Math.max(qTokens.length, rTokens.length);
    const qCovered = shared / qTokens.length;
    if (qCovered < 0.5) continue;
    const score = overlap + qCovered;
    if (score > bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Corrige as kcal quando a fonte devolveu macros que não fecham com a energia
 * declarada (ex.: IA diz 56 kcal para 1P/4C/1G = 29 kcal). Mantém as kcal originais
 * se não houver macros.
 */
export function reconcileCalories(
  calories: number,
  protein_g: number,
  carbs_g: number,
  fat_g: number,
): number {
  const p = Number(protein_g) || 0;
  const c = Number(carbs_g) || 0;
  const f = Number(fat_g) || 0;
  if (p + c + f <= 0) return Math.round(calories);
  const fromMacros = macrosToCalories(p, c, f);
  if (fromMacros <= 0) return Math.round(calories);
  return isMacroCoherent(calories, p, c, f) ? Math.round(calories) : fromMacros;
}
