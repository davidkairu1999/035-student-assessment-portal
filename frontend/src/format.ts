import type { Gradebook, ScoreChange } from './api';
export const percentLabel = (value: number | null) => value === null ? 'No graded scores' : `${value.toFixed(2)}%`;
export const dateLabel = (value: string) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));
export function parsePoints(value: string, maximum: number): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed) || !Number.isSafeInteger(Number(trimmed)) || Number(trimmed) > maximum) throw new Error(`Enter a whole number from 0 to ${maximum}, or leave blank for missing.`);
  return Number(trimmed);
}
export function parseMaximum(value: string): number {
  const maximum = parsePoints(value, 1000);
  if (maximum === null || maximum === 0) throw new Error('Maximum points must be a whole number from 1 to 1,000.');
  return maximum;
}
export const cellKey = (studentId: string, assessmentId: string) => JSON.stringify([studentId, assessmentId]);
export function scoreChanges(book: Gradebook, drafts: Record<string, string>): ScoreChange[] {
  const changes: ScoreChange[] = [];
  for (const row of book.rows) for (const score of row.scores) {
    const key = cellKey(row.student_id, score.assessment_id);
    if (!(key in drafts)) continue;
    let points: number | null;
    try { points = parsePoints(drafts[key], score.max_points); }
    catch (error) { throw new Error(`${row.identifier}: ${error instanceof Error ? error.message : 'Invalid score.'}`, { cause: error }); }
    if (points !== score.points) changes.push({ student_id: row.student_id, assessment_id: score.assessment_id, points });
  }
  if (changes.length > 500) throw new Error('Save at most 500 changed scores in one batch. Discard some edits before saving.');
  return changes;
}
