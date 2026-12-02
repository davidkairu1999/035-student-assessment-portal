import { z } from 'zod';

const count = z.number().int().safe().nonnegative();
const id = z.string().min(1);
const timestamp = z.iso.datetime({ offset: true });
const points = count.max(1000).nullable();
const percentage = z.number().min(0).max(100).nullable();
const unique = (ids: string[]) => new Set(ids).size === ids.length;
const sum = <T,>(items: T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0);
export function calculatedPercentage(earned: number, possible: number): number | null {
  if (!Number.isSafeInteger(earned) || !Number.isSafeInteger(possible) || earned < 0 || possible <= 0) return null;
  const numerator = BigInt(earned) * 10000n;
  const denominator = BigInt(possible);
  return Number((2n * numerator + denominator) / (2n * denominator)) / 100;
}
const totals = { earned_points: count, possible_points: count, graded_count: count, missing_count: count, percentage };
type Totals = { earned_points: number; possible_points: number; graded_count: number; missing_count: number; percentage: number | null };
type Score = { points: number | null; max_points: number };
function validTotals(value: Totals, scores: Score[]) {
  const graded = scores.filter(score => score.points !== null);
  return scores.every(score => score.points === null || score.points <= score.max_points) && value.graded_count === graded.length && value.missing_count === scores.length - graded.length && value.earned_points === sum(graded, score => score.points ?? 0) && value.possible_points === sum(graded, score => score.max_points) && value.percentage === calculatedPercentage(value.earned_points, value.possible_points);
}
export const classSchema = z.object({ id, name: z.string().min(1).max(120), description: z.string().max(500), created_at: timestamp });
export const studentSchema = z.object({ id, identifier: z.string().regex(/^SYN-[A-Z0-9-]{1,24}$/), created_at: timestamp });
export const assessmentSchema = z.object({ id, class_id: id, title: z.string().min(1).max(120), max_points: count.min(1).max(1000), assessed_on: z.iso.date(), created_at: timestamp });
const scoreSchema = z.object({ assessment_id: id, points, max_points: count.min(1).max(1000) });
const rowSchema = z.object({ student_id: id, identifier: z.string(), scores: z.array(scoreSchema), ...totals }).refine(row => validTotals(row, row.scores), 'Student totals must match graded scores.');
export const gradebookSchema = z.object({
  class: classSchema, students: z.array(studentSchema), assessments: z.array(assessmentSchema), rows: z.array(rowSchema),
  summary: z.object({ student_count: count, assessment_count: count, ...totals }),
}).refine(book => {
  const scores = book.rows.flatMap(row => row.scores);
  return unique(book.students.map(student => student.id)) && unique(book.assessments.map(assessment => assessment.id)) && book.summary.student_count === book.students.length && book.summary.assessment_count === book.assessments.length && book.rows.length === book.students.length && validTotals(book.summary, scores) && book.assessments.every(assessment => assessment.class_id === book.class.id) && book.rows.every((row, index) => row.student_id === book.students[index].id && row.identifier === book.students[index].identifier && row.scores.length === book.assessments.length && row.scores.every((score, column) => score.assessment_id === book.assessments[column].id && score.max_points === book.assessments[column].max_points));
}, 'Gradebook relationships and totals must agree.');
export const studentReportSchema = z.object({
  class: classSchema, student: studentSchema,
  assessments: z.array(z.object({ assessment_id: id, title: z.string(), max_points: count.min(1).max(1000), points, percentage })), ...totals,
}).refine(report => unique(report.assessments.map(assessment => assessment.assessment_id)) && validTotals(report, report.assessments) && report.assessments.every(assessment => assessment.percentage === (assessment.points === null ? null : calculatedPercentage(assessment.points, assessment.max_points))), 'Student report totals must match its graded assessments.');
export const assessmentReportSchema = z.object({
  class: classSchema, assessment: assessmentSchema,
  students: z.array(z.object({ student_id: id, identifier: z.string(), points, percentage })), ...totals,
}).refine(report => report.assessment.class_id === report.class.id && unique(report.students.map(student => student.student_id)) && validTotals(report, report.students.map(student => ({ ...student, max_points: report.assessment.max_points }))) && report.students.every(student => student.percentage === (student.points === null ? null : calculatedPercentage(student.points, report.assessment.max_points))), 'Assessment report totals must match its graded students.');
export type Classroom = z.infer<typeof classSchema>;
export type Student = z.infer<typeof studentSchema>;
export type Assessment = z.infer<typeof assessmentSchema>;
export type Gradebook = z.infer<typeof gradebookSchema>;
export type StudentReport = z.infer<typeof studentReportSchema>;
export type AssessmentReport = z.infer<typeof assessmentReportSchema>;
export type ScoreChange = { student_id: string; assessment_id: string; points: number | null };
export type AssessmentInput = { title: string; max_points: number; assessed_on: string };

async function request<T>(path: string, schema: z.ZodType<T>, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, { ...options, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'Project100', ...options.headers } });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const detail = typeof body === 'object' && body !== null && 'detail' in body ? body.detail : null;
    throw new Error(typeof detail === 'string' ? detail : Array.isArray(detail) ? 'Check the submitted fields and point limits, then try again.' : `The server could not complete this request (${response.status}). Please retry.`);
  }
  const data: unknown = await response.json(); const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error('The server returned unexpected data. Please retry.');
  return parsed.data;
}
const encoded = encodeURIComponent;
export const api = {
  classes: (signal?: AbortSignal) => request('/classes', z.array(classSchema), { signal }),
  students: (signal?: AbortSignal) => request('/students', z.array(studentSchema), { signal }),
  createClass: (input: { name: string; description: string }) => request('/classes', classSchema, { method: 'POST', body: JSON.stringify(input) }),
  createStudent: (identifier: string) => request('/students', studentSchema, { method: 'POST', body: JSON.stringify({ identifier }) }),
  enroll: (classId: string, studentId: string) => request(`/classes/${encoded(classId)}/students`, studentSchema, { method: 'POST', body: JSON.stringify({ student_id: studentId }) }),
  saveAssessment: (classId: string, input: AssessmentInput, assessment?: Assessment) => request(`/classes/${encoded(classId)}/assessments${assessment ? `/${encoded(assessment.id)}` : ''}`, assessmentSchema, { method: assessment ? 'PUT' : 'POST', body: JSON.stringify(input) }),
  gradebook: (classId: string, signal?: AbortSignal) => request(`/classes/${encoded(classId)}/gradebook`, gradebookSchema, { signal }),
  saveScores: (classId: string, scores: ScoreChange[]) => request(`/classes/${encoded(classId)}/scores`, z.object({ updated_count: count, gradebook: gradebookSchema }).refine(result => result.updated_count === scores.length, 'Accepted score count must match this batch.'), { method: 'PUT', body: JSON.stringify({ scores }) }),
  studentReport: (classId: string, studentId: string, signal?: AbortSignal) => request(`/classes/${encoded(classId)}/students/${encoded(studentId)}/report`, studentReportSchema, { signal }),
  assessmentReport: (classId: string, assessmentId: string, signal?: AbortSignal) => request(`/classes/${encoded(classId)}/assessments/${encoded(assessmentId)}/report`, assessmentReportSchema, { signal }),
};
export const messageFor = (error: unknown): string => error instanceof Error ? error.message : 'Unable to reach the server. Please retry.';
