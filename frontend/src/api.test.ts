import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, assessmentReportSchema, gradebookSchema, messageFor, studentReportSchema } from './api';
import fixtures from './test-fixtures.json';
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

describe('same-origin assessment client', () => {
  it('loads classes, fictional identifiers and the selected gradebook with cancellation', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response(fixtures.classes)).mockResolvedValueOnce(response(fixtures.students)).mockResolvedValueOnce(response(fixtures.gradebook)); vi.stubGlobal('fetch', fetch);
    const signal = new AbortController().signal;
    expect(await api.classes(signal)).toHaveLength(2); expect(await api.students(signal)).toHaveLength(5); expect((await api.gradebook('c1', signal)).summary.percentage).toBe(72.86);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/classes', '/api/students', '/api/classes/c1/gradebook']); expect(fetch.mock.calls[2][1].signal).toBe(signal);
  });
  it('creates and enrolls through explicit mutation routes with required headers', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response(fixtures.classes[0])).mockResolvedValueOnce(response(fixtures.students[0])).mockResolvedValueOnce(response(fixtures.students[0])); vi.stubGlobal('fetch', fetch);
    await api.createClass({ name: 'Synthetic Lab', description: '' }); await api.createStudent('SYN-NEW'); await api.enroll('c1', 's1');
    expect(fetch.mock.calls.map(([url, options]) => [url, options.method])).toEqual([['/api/classes', 'POST'], ['/api/students', 'POST'], ['/api/classes/c1/students', 'POST']]);
    expect(fetch.mock.calls[0][1].headers['X-Requested-With']).toBe('Project100'); expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ student_id: 's1' });
  });
  it('creates and edits assessments without changing their class relationship', async () => {
    const assessment = fixtures.gradebook.assessments[0];
    const fetch = vi.fn().mockImplementation(async () => response(assessment)); vi.stubGlobal('fetch', fetch);
    const input = { title: 'Fraction Check', max_points: 20, assessed_on: '2026-11-10' };
    await api.saveAssessment('c1', input); await api.saveAssessment('c1', input, assessment);
    expect(fetch.mock.calls.map(([url, options]) => [url, options.method])).toEqual([['/api/classes/c1/assessments', 'POST'], ['/api/classes/c1/assessments/a1', 'PUT']]);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual(input);
  });
  it('sends one atomic batch preserving null and zero and validates accepted count', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ updated_count: 2, gradebook: fixtures.gradebook })).mockResolvedValueOnce(response({ updated_count: 1, gradebook: fixtures.gradebook })); vi.stubGlobal('fetch', fetch);
    const changes = [{ student_id: 's1', assessment_id: 'a1', points: 0 }, { student_id: 's2', assessment_id: 'a1', points: null }];
    await api.saveScores('c1', changes); expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ scores: changes }); expect(fetch.mock.calls[0][1].method).toBe('PUT');
    await expect(api.saveScores('c1', changes)).rejects.toThrow('unexpected data');
  });
  it('encodes opaque report identifiers and validates returned reports', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response(fixtures.studentReport)).mockResolvedValueOnce(response(fixtures.assessmentReport)); vi.stubGlobal('fetch', fetch);
    expect((await api.studentReport('c/1', 's/1')).percentage).toBe(80);
    expect((await api.assessmentReport('c1', 'a1')).percentage).toBe(45);
    expect(fetch.mock.calls[0][0]).toBe('/api/classes/c%2F1/students/s%2F1/report');
  });
  it('returns actionable API errors and generic malformed transport errors', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ detail: 'Maximum cannot be below a saved score.' }, 422)).mockResolvedValueOnce(response({ detail: [{}] }, 422)).mockResolvedValueOnce(new Response('offline', { status: 503 })); vi.stubGlobal('fetch', fetch);
    await expect(api.classes()).rejects.toThrow('Maximum cannot'); await expect(api.classes()).rejects.toThrow('Check the submitted'); await expect(api.classes()).rejects.toThrow('(503)');
    expect(messageFor(new Error('Offline'))).toBe('Offline'); expect(messageFor(null)).toContain('Unable to reach');
  });
  it('rejects malformed numeric success data without an uncaught BigInt conversion', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ ...fixtures.gradebook, summary: { ...fixtures.gradebook.summary, earned_points: 1.5 } })));
    await expect(api.gradebook('c1')).rejects.toThrow('unexpected data');
  });
});

describe('gradebook and report invariants', () => {
  it('accepts actual fixture reports and zero versus missing denominators', () => {
    const book = gradebookSchema.parse(fixtures.gradebook);
    expect(book.rows[1].scores[0].points).toBe(0); expect(book.rows[1].scores[1].points).toBeNull(); expect(book.rows[1].possible_points).toBe(30);
    expect(studentReportSchema.parse(fixtures.studentReport).possible_points).toBe(60); expect(assessmentReportSchema.parse(fixtures.assessmentReport).percentage).toBe(45);
  });
  it('rejects pooled drift, incorrect missing counts and gradebook relationships', () => {
    const mutate = [
      (book: typeof fixtures.gradebook) => { book.summary.percentage = 66.22; },
      (book: typeof fixtures.gradebook) => { book.summary.missing_count = 2; },
      (book: typeof fixtures.gradebook) => { book.rows[1].possible_points = 70; },
      (book: typeof fixtures.gradebook) => { book.rows[0].scores[0].max_points = 30; },
      (book: typeof fixtures.gradebook) => { book.assessments[0].class_id = 'c2'; },
      (book: typeof fixtures.gradebook) => { book.rows[0].student_id = 's5'; },
      (book: typeof fixtures.gradebook) => { book.students[1].id = book.students[0].id; },
    ];
    for (const change of mutate) { const invalid = structuredClone(fixtures.gradebook); change(invalid); expect(gradebookSchema.safeParse(invalid).success).toBe(false); }
  });
  it('rejects report totals and per-score percentages that disagree', () => {
    const report = structuredClone(fixtures.studentReport); report.assessments[0].percentage = 91;
    expect(studentReportSchema.safeParse(report).success).toBe(false);
    expect(assessmentReportSchema.safeParse({ ...fixtures.assessmentReport, earned_points: 20 }).success).toBe(false);
    const invalid = structuredClone(fixtures.assessmentReport); invalid.students[0].percentage = null;
    expect(assessmentReportSchema.safeParse(invalid).success).toBe(false);
  });
  it('rejects booleans, fractional points and unsafe integers', () => {
    for (const value of [false, 0.5, '18', 9007199254740992]) {
      const invalid = structuredClone(fixtures.gradebook) as unknown as { rows: { scores: { points: unknown }[] }[] };
      invalid.rows[0].scores[0].points = value;
      expect(() => gradebookSchema.safeParse(invalid)).not.toThrow(); expect(gradebookSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
