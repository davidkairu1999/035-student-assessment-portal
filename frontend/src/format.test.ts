import { describe, expect, it } from 'vitest';
import { calculatedPercentage, gradebookSchema } from './api';
import { cellKey, dateLabel, parseMaximum, parsePoints, percentLabel, scoreChanges } from './format';
import fixtures from './test-fixtures.json';
const book = gradebookSchema.parse(fixtures.gradebook);

describe('exact grade semantics', () => {
  it('distinguishes missing from zero and accepts bounded whole points', () => {
    expect(parsePoints('', 20)).toBeNull(); expect(parsePoints('  ', 20)).toBeNull();
    expect(parsePoints('0', 20)).toBe(0); expect(parsePoints(' 20 ', 20)).toBe(20); expect(parsePoints('1000', 1000)).toBe(1000);
  });
  it.each(['-1', '20.5', '1e1', '21', 'NaN', 'Infinity', '1,000', '9007199254740992'])('rejects invalid score %j', value => expect(() => parsePoints(value, 20)).toThrow('whole number'));
  it('validates strictly positive maximum points', () => {
    expect(parseMaximum('1000')).toBe(1000);
    for (const value of ['0', '', '1001', '20.5']) expect(() => parseMaximum(value)).toThrow();
  });
  it('rounds half up at a tie and keeps a graded zero meaningful', () => {
    expect(calculatedPercentage(1, 32)).toBe(3.13); expect(calculatedPercentage(102, 140)).toBe(72.86);
    expect(calculatedPercentage(0, 20)).toBe(0); expect(calculatedPercentage(0, 0)).toBeNull();
    expect(calculatedPercentage(1.5, 20)).toBeNull(); expect(calculatedPercentage(1, Infinity)).toBeNull();
    expect(percentLabel(null)).toBe('No graded scores'); expect(percentLabel(0)).toBe('0.00%');
    expect(dateLabel('2026-11-10')).toBe('Nov 10, 2026');
  });
  it('submits changed pairs only, including explicit zero and clearing to missing', () => {
    expect(scoreChanges(book, { [cellKey('s1', 'a1')]: '018', [cellKey('s1', 'a3')]: '0', [cellKey('s2', 'a1')]: '' })).toEqual([{ student_id: 's1', assessment_id: 'a3', points: 0 }, { student_id: 's2', assessment_id: 'a1', points: null }]);
    expect(scoreChanges(book, {})).toEqual([]);
  });
  it('identifies invalid drafts before building a partial batch', () => {
    expect(() => scoreChanges(book, { [cellKey('s1', 'a1')]: '19', [cellKey('s2', 'a3')]: '11' })).toThrow('SYN-002');
  });
  it('rejects a batch larger than 500 changed cells', () => {
    const drafts: Record<string, string> = {};
    const rows = Array.from({ length: 501 }, (_, index) => { const student_id = `synthetic-${index}`; drafts[cellKey(student_id, 'a1')] = '19'; return { ...book.rows[0], student_id }; });
    expect(() => scoreChanges({ ...book, rows }, drafts)).toThrow('500');
  });
});
