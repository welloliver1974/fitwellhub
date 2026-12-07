// Frequência de treino e fator de atividade para o TDEE.
//
// PROBLEMA HISTÓRICO: o app contava LINHAS de `workout_sessions` e dividia por 4.
// Um único dia de treino pode gravar várias linhas (ficha + cada etapa de cardio),
// então quem registra cardio junto com a musculação aparecia com "20 treinos/semana"
// — número impossível, mostrado na tela e usado para escolher o multiplicador do TDEE.
//
// REGRA ATUAL: conta DIAS DISTINTOS de treino (data civil de São Paulo) na janela de
// 28 dias e divide por 4. Cada dia conta uma vez, não importa quantas linhas tenha.

import { getLocalDate } from "@/lib/utils";

type SessionRow = { completed_at?: string | null };

/** Dias civis (São Paulo) distintos com pelo menos uma sessão. Ignora timestamps inválidos. */
export function countTrainingDays(rows: readonly SessionRow[] | null | undefined): number {
  if (!rows?.length) return 0;
  const days = new Set<string>();
  for (const r of rows) {
    if (!r?.completed_at) continue;
    const d = new Date(r.completed_at);
    if (Number.isNaN(d.getTime())) continue;
    days.add(getLocalDate(d));
  }
  return days.size;
}

/** Média de treinos por semana na janela (padrão: 4 semanas = 28 dias). */
export function sessionsPerWeekFrom(
  rows: readonly SessionRow[] | null | undefined,
  weeks = 4,
): number {
  const safeWeeks = weeks > 0 ? weeks : 4;
  return countTrainingDays(rows) / safeWeeks;
}

/**
 * Multiplicador de atividade (Mifflin-St Jeor) a partir da frequência semanal.
 * Faixas clássicas: 1,2 sedentário · 1,375 leve (1-2,9) · 1,55 moderado (3-4,9)
 * · 1,725 muito ativo (>=5).
 */
export function activityFactorFor(sessionsPerWeek: number): number {
  if (sessionsPerWeek >= 5) return 1.725;
  if (sessionsPerWeek >= 3) return 1.55;
  if (sessionsPerWeek >= 1) return 1.375;
  return 1.2;
}

export function activityLabelFor(factor: number): string {
  if (factor >= 1.725) return "Muito Ativo (>= 5 treinos/sem)";
  if (factor >= 1.55) return "Moderadamente Ativo (3 a 4,9 treinos/sem)";
  if (factor >= 1.375) return "Levemente Ativo (1 a 2,9 treinos/sem)";
  return "Sedentário (< 1 treino/sem)";
}
