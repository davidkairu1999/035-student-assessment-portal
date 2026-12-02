import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

type ClassRecord = { id: string; name: string; description: string };
type Student = { id: string; identifier: string };
type Assessment = { id: string; title: string; max_points: number; assessed_on: string };
type Totals = { earned_points: number; possible_points: number; graded_count: number; missing_count: number; percentage: number | null };
type Gradebook = {
  class: ClassRecord; students: Student[]; assessments: Assessment[];
  rows: Array<Totals & { student_id: string; identifier: string; scores: Array<{ assessment_id: string; points: number | null; max_points: number }> }>;
  summary: Totals & { student_count: number; assessment_count: number };
};
type StudentReport = Totals & { assessments: Array<{ assessment_id: string; points: number | null; percentage: number | null }> };
type AssessmentReport = Totals & { students: Array<{ student_id: string; points: number | null; percentage: number | null }> };
const mutationHeaders = { Origin: 'http://127.0.0.1:8035', 'X-Requested-With': 'Project100' };

async function get<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(path);
  expect(response.ok()).toBe(true);
  return await response.json() as T;
}
async function openWorkspace(page: Page) {
  await page.goto('/');
  await expect(page.getByLabel('Class selector', { exact: true })).toHaveValue('c1');
  await expect(page.getByRole('table', { name: 'Scores for selected class', exact: true })).toBeVisible();
}
const scoreInput = (page: Page, identifier: string, title: string) => page.getByLabel(`Score for ${identifier} in ${title}`, { exact: true });

// Capture seeded evidence before persistent class, roster, assessment and score mutations.
for (const width of [375, 768, 1440]) {
  test(`pristine ${width}px keyboard, accessibility, overflow and screenshot`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 1000 });
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await openWorkspace(page);
    expect((await get<ClassRecord[]>(request, '/api/classes')).map(item => item.id).sort()).toEqual(['c1', 'c2']);
    expect((await get<Student[]>(request, '/api/students')).map(item => item.id).sort()).toEqual(['s1', 's2', 's3', 's4', 's5']);
    const gradebook = await get<Gradebook>(request, '/api/classes/c1/gradebook');
    expect(gradebook.summary).toMatchObject({ student_count: 3, assessment_count: 3, earned_points: 102, possible_points: 140, graded_count: 6, missing_count: 3, percentage: 72.86 });
    await expect(page.getByRole('table', { name: 'Scores for selected class', exact: true }).locator('tbody tr')).toHaveCount(3);
    await expect(scoreInput(page, 'SYN-002', 'Fraction Check')).toHaveValue('0');
    await expect(scoreInput(page, 'SYN-002', 'Ratio Project')).toHaveValue('');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Create class', exact: true }).click();
    await expect(page.getByRole('dialog').getByLabel('Class name', { exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(pageErrors).toEqual([]);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => window.scrollTo(0, 0));
    const folder = resolve('../docs/screenshots');
    await mkdir(folder, { recursive: true });
    await page.screenshot({ path: `${folder}/assessment-${width}.png`, fullPage: true, animations: 'disabled' });
  });
}

test('seed gradebook and both reports agree on graded-only points, zero and missing', async ({ page, request }) => {
  await openWorkspace(page);
  const book = await get<Gradebook>(request, '/api/classes/c1/gradebook');
  expect(book.rows.map(row => [row.identifier, row.earned_points, row.possible_points, row.percentage])).toEqual([
    ['SYN-001', 48, 60, 80], ['SYN-002', 8, 30, 26.67], ['SYN-003', 46, 50, 92],
  ]);
  const table = page.getByRole('table', { name: 'Scores for selected class', exact: true });
  await expect(table).toContainText('26.67%');
  await expect(table).toContainText('80.00%');
  await page.getByRole('button', { name: 'View student report SYN-001', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Student report', exact: true })).toBeVisible();
  const student = await get<StudentReport>(request, '/api/classes/c1/students/s1/report');
  expect(student).toMatchObject({ earned_points: 48, possible_points: 60, graded_count: 2, missing_count: 1, percentage: 80 });
  expect(student.assessments.find(item => item.assessment_id === 'a3')?.points).toBeNull();
  await expect(dialog).toContainText('80.00%');
  await expect(dialog).toContainText('Missing');
  expect(await dialog.getByRole('table', { name: 'Student assessment scores', exact: true }).locator('tbody tr').evaluateAll(rows => rows.map(row => Array.from(row.querySelectorAll('th,td'), cell => cell.textContent)))).toEqual([
    ['Fraction Check', '18', '20', '90.00%'], ['Ratio Project', '30', '40', '75.00%'], ['Algebra Exit', 'Missing', '10', 'No graded scores'],
  ]);
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.getByRole('button', { name: 'View assessment report Fraction Check', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Assessment report', exact: true })).toBeVisible();
  const assessment = await get<AssessmentReport>(request, '/api/classes/c1/assessments/a1/report');
  expect(assessment).toMatchObject({ earned_points: 18, possible_points: 40, graded_count: 2, missing_count: 1, percentage: 45 });
  expect(assessment.students.map(student => student.points)).toEqual([18, 0, null]);
  await expect(dialog).toContainText('45.00%');
  await expect(dialog).toContainText('Missing');
  expect(await dialog.getByRole('table', { name: 'Assessment student scores', exact: true }).locator('tbody tr').evaluateAll(rows => rows.map(row => Array.from(row.querySelectorAll('th,td'), cell => cell.textContent)))).toEqual([
    ['SYN-001', '18', '20', '90.00%'], ['SYN-002', '0', '20', '0.00%'], ['SYN-003', 'Missing', '20', 'No graded scores'],
  ]);
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.getByLabel('Class selector', { exact: true }).selectOption('c2');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  expect((await get<Gradebook>(request, '/api/classes/c2/gradebook')).summary).toMatchObject({ earned_points: 24, possible_points: 30, graded_count: 1, missing_count: 1, percentage: 80 });
});

test('dirty class switching requires an explicit keep or discard decision', async ({ page, request }) => {
  await openWorkspace(page);
  await scoreInput(page, 'SYN-001', 'Fraction Check').fill('19');
  await expect(page.getByRole('button', { name: 'Create assessment', exact: true })).toBeDisabled();
  await page.getByLabel('Class selector', { exact: true }).selectOption('c2');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Discard unsaved scores?', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(page.getByLabel('Class selector', { exact: true })).toHaveValue('c1');
  await expect(scoreInput(page, 'SYN-001', 'Fraction Check')).toHaveValue('19');
  await page.getByLabel('Class selector', { exact: true }).selectOption('c2');
  await dialog.getByRole('button', { name: 'Discard and switch', exact: true }).click();
  await expect(page.getByLabel('Class selector', { exact: true })).toHaveValue('c2');
  await expect(page.getByRole('table', { name: 'Scores for selected class', exact: true }).locator('tbody tr')).toHaveCount(2);
  await page.getByLabel('Class selector', { exact: true }).selectOption('c1');
  await expect(scoreInput(page, 'SYN-001', 'Fraction Check')).toHaveValue('18');
  expect((await get<Gradebook>(request, '/api/classes/c1/gradebook')).summary.percentage).toBe(72.86);
});

test('synthetic setup, enrollment, atomic changed-cell scores and reload preserve zero versus missing', async ({ page, request }) => {
  await openWorkspace(page);
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Create class', exact: true }).click();
  await dialog.getByLabel('Class name', { exact: true }).fill('Browser Practice Lab');
  await dialog.getByRole('textbox', { name: 'Class description', exact: true }).fill('Synthetic browser verification only');
  await dialog.getByRole('button', { name: 'Create class', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const createdClass = (await get<ClassRecord[]>(request, '/api/classes')).find(item => item.name === 'Browser Practice Lab');
  expect(createdClass).toBeDefined();
  await page.getByLabel('Class selector', { exact: true }).selectOption(createdClass!.id);
  await page.getByRole('button', { name: 'Create student', exact: true }).click();
  await dialog.getByLabel('Student identifier', { exact: true }).fill('SYN-BROWSER-001');
  await dialog.getByRole('button', { name: 'Create student', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const student = (await get<Student[]>(request, '/api/students')).find(item => item.identifier === 'SYN-BROWSER-001');
  expect(student).toBeDefined();
  await page.getByRole('button', { name: 'Enroll student', exact: true }).click();
  await dialog.getByLabel('Student to enroll', { exact: true }).selectOption(student!.id);
  await dialog.getByRole('button', { name: 'Enroll student', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  for (const [title, max, date] of [['Browser Check', '10', '2026-11-10'], ['Browser Project', '30', '2026-11-17']]) {
    await page.getByRole('button', { name: 'Create assessment', exact: true }).click();
    await dialog.getByLabel('Assessment title', { exact: true }).fill(title);
    await dialog.getByLabel('Maximum points', { exact: true }).fill(max);
    await dialog.getByLabel('Assessment date', { exact: true }).fill(date);
    await dialog.getByRole('button', { name: 'Create assessment', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  let book = await get<Gradebook>(request, `/api/classes/${createdClass!.id}/gradebook`);
  expect(book.summary).toMatchObject({ student_count: 1, assessment_count: 2, graded_count: 0, missing_count: 2, earned_points: 0, possible_points: 0, percentage: null });
  await scoreInput(page, student!.identifier, 'Browser Check').fill('11');
  await scoreInput(page, student!.identifier, 'Browser Project').fill('15');
  await page.getByRole('button', { name: 'Save score changes', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('whole number from 0 to 10');
  expect((await get<Gradebook>(request, `/api/classes/${createdClass!.id}/gradebook`)).summary.graded_count).toBe(0);
  await scoreInput(page, student!.identifier, 'Browser Check').fill('0');
  const scoresPath = `**/api/classes/${createdClass!.id}/scores`;
  await page.route(scoresPath, route => route.abort('failed'));
  await page.getByRole('button', { name: 'Save score changes', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(scoreInput(page, student!.identifier, 'Browser Check')).toHaveValue('0');
  await expect(scoreInput(page, student!.identifier, 'Browser Project')).toHaveValue('15');
  expect((await get<Gradebook>(request, `/api/classes/${createdClass!.id}/gradebook`)).summary.graded_count).toBe(0);
  await page.unroute(scoresPath);
  const pending = page.waitForRequest(req => req.method() === 'PUT' && req.url().endsWith(`/api/classes/${createdClass!.id}/scores`));
  await page.getByRole('button', { name: 'Save score changes', exact: true }).click();
  const payload = (await pending).postDataJSON() as { scores: Array<{ student_id: string; assessment_id: string; points: number | null }> };
  expect(payload.scores).toHaveLength(2);
  expect(payload.scores.map(item => item.points).sort((a, b) => Number(a) - Number(b))).toEqual([0, 15]);
  await expect(page.getByRole('button', { name: 'Save score changes', exact: true })).toBeDisabled();
  book = await get<Gradebook>(request, `/api/classes/${createdClass!.id}/gradebook`);
  expect(book.summary).toMatchObject({ earned_points: 15, possible_points: 40, graded_count: 2, missing_count: 0, percentage: 37.5 });
  await page.reload();
  await page.getByLabel('Class selector', { exact: true }).selectOption(createdClass!.id);
  await expect(scoreInput(page, student!.identifier, 'Browser Check')).toHaveValue('0');
  await expect(scoreInput(page, student!.identifier, 'Browser Project')).toHaveValue('15');
  await scoreInput(page, student!.identifier, 'Browser Check').fill('');
  const removal = page.waitForRequest(req => req.method() === 'PUT' && req.url().endsWith(`/api/classes/${createdClass!.id}/scores`));
  await page.getByRole('button', { name: 'Save score changes', exact: true }).click();
  expect((await removal).postDataJSON()).toEqual({ scores: [{ student_id: student!.id, assessment_id: book.assessments.find(item => item.title === 'Browser Check')!.id, points: null }] });
  await expect(page.getByRole('button', { name: 'Save score changes', exact: true })).toBeDisabled();
  book = await get<Gradebook>(request, `/api/classes/${createdClass!.id}/gradebook`);
  expect(book.summary).toMatchObject({ earned_points: 15, possible_points: 30, graded_count: 1, missing_count: 1, percentage: 50 });
  await page.getByRole('button', { name: 'Edit assessment Browser Project', exact: true }).click();
  await dialog.getByLabel('Maximum points', { exact: true }).fill('14');
  await dialog.getByRole('button', { name: 'Save assessment', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  expect((await get<Gradebook>(request, `/api/classes/${createdClass!.id}/gradebook`)).summary.percentage).toBe(50);
  await dialog.getByLabel('Maximum points', { exact: true }).fill('40');
  await dialog.getByRole('button', { name: 'Save assessment', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await get<Gradebook>(request, `/api/classes/${createdClass!.id}/gradebook`)).summary).toMatchObject({ earned_points: 15, possible_points: 40, percentage: 37.5 });
  await page.getByRole('button', { name: 'View student report SYN-BROWSER-001', exact: true }).click();
  await expect(dialog).toContainText('37.50%');
  await expect(dialog).toContainText('Missing');
});

test('real bulk rollback rejects invalid points and duplicate pairs without partial changes', async ({ request }) => {
  const before = await get<Gradebook>(request, '/api/classes/c1/gradebook');
  const bad = await request.put('/api/classes/c1/scores', { headers: mutationHeaders, data: { scores: [
    { student_id: 's1', assessment_id: 'a1', points: 19 },
    { student_id: 's2', assessment_id: 'a3', points: 11 },
  ] } });
  expect(bad.status()).toBe(422);
  expect(await get<Gradebook>(request, '/api/classes/c1/gradebook')).toEqual(before);
  const duplicate = await request.put('/api/classes/c1/scores', { headers: mutationHeaders, data: { scores: [
    { student_id: 's1', assessment_id: 'a1', points: 19 },
    { student_id: 's1', assessment_id: 'a1', points: 20 },
  ] } });
  expect(duplicate.status()).toBe(422);
  expect(await get<Gradebook>(request, '/api/classes/c1/gradebook')).toEqual(before);
});

test('failed real gradebook request recovers without replacing the backend', async ({ page }) => {
  await page.route('**/api/classes/*/gradebook', route => route.abort('failed'));
  await page.goto('/');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/classes/*/gradebook');
  await page.getByRole('button', { name: 'Retry loading', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Scores for selected class', exact: true })).toBeVisible();
  await page.getByLabel('Class selector', { exact: true }).selectOption('c1');
  await expect(scoreInput(page, 'SYN-001', 'Fraction Check')).toHaveValue('18');
  await expect(page.getByRole('alert')).toHaveCount(0);
});
