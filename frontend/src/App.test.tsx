import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { api, classSchema, gradebookSchema, studentReportSchema, studentSchema } from './api';
import fixtures from './test-fixtures.json';
const book = gradebookSchema.parse(fixtures.gradebook);
const science = gradebookSchema.parse(fixtures.science);
const ready = () => screen.findByRole('table', { name: 'Scores for selected class' });
beforeEach(() => {
  vi.spyOn(api, 'classes').mockResolvedValue(fixtures.classes.map(item => classSchema.parse(item)));
  vi.spyOn(api, 'students').mockResolvedValue(fixtures.students.map(student => studentSchema.parse(student)));
  vi.spyOn(api, 'gradebook').mockImplementation(async id => id === 'c2' ? science : book);
});
afterEach(() => vi.restoreAllMocks());

describe('Meridian workspace', () => {
  it('shows pooled graded totals and distinct missing versus zero cells', async () => {
    render(<App />); const table = await ready();
    const summary = screen.getByRole('region', { name: 'Class performance summary' });
    expect(summary).toHaveTextContent('72.86%'); expect(summary).toHaveTextContent('102 earned / 140 possible graded points');
    expect(within(table).getByRole('textbox', { name: 'Score for SYN-002 in Fraction Check' })).toHaveValue('0');
    expect(within(table).getByRole('textbox', { name: 'Score for SYN-002 in Ratio Project' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Save score changes' })).toBeDisabled();
  });
  it('saves changed cells together, including a new zero and clearing an existing zero', async () => {
    const user = userEvent.setup(); const changed = structuredClone(book);
    Object.assign(changed.rows[0], { possible_points: 70, graded_count: 3, missing_count: 0, percentage: 68.57 }); changed.rows[0].scores[2].points = 0;
    Object.assign(changed.rows[1], { possible_points: 10, graded_count: 1, missing_count: 2, percentage: 80 }); changed.rows[1].scores[0].points = null;
    Object.assign(changed.summary, { possible_points: 130, percentage: 78.46 });
    const save = vi.spyOn(api, 'saveScores').mockResolvedValue({ updated_count: 2, gradebook: gradebookSchema.parse(changed) });
    render(<App />); await ready();
    await user.type(screen.getByRole('textbox', { name: 'Score for SYN-001 in Algebra Exit' }), '0');
    await user.clear(screen.getByRole('textbox', { name: 'Score for SYN-002 in Fraction Check' }));
    await user.click(screen.getByRole('button', { name: 'Save score changes' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('2 score changes saved together.'));
    expect(save).toHaveBeenCalledWith('c1', [{ student_id: 's1', assessment_id: 'a3', points: 0 }, { student_id: 's2', assessment_id: 'a1', points: null }]);
    expect(screen.getByRole('region', { name: 'Class performance summary' })).toHaveTextContent('78.46%');
    expect(screen.getByRole('button', { name: 'Save score changes' })).toBeDisabled();
  });
  it('blocks invalid scores before the network and preserves failed-save drafts', async () => {
    const user = userEvent.setup(); const save = vi.spyOn(api, 'saveScores').mockRejectedValue(new Error('The batch was rejected.'));
    render(<App />); await ready(); const input = screen.getByRole('textbox', { name: 'Score for SYN-001 in Fraction Check' });
    fireEvent.change(input, { target: { value: '21' } }); expect(input).toHaveAttribute('aria-invalid', 'true');
    await user.click(screen.getByRole('button', { name: 'Save score changes' })); expect(await screen.findByRole('alert')).toHaveTextContent('0 to 20'); expect(save).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '19' } }); await user.click(screen.getByRole('button', { name: 'Save score changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The batch was rejected.'); expect(input).toHaveValue('19');
    expect(screen.getByRole('button', { name: 'Create assessment' })).toBeDisabled(); expect(screen.getByRole('button', { name: 'Enroll student' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Discard score changes' })); expect(input).toHaveValue('18'); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('requires explicit discard before changing a class with unsaved scores', async () => {
    const user = userEvent.setup(); render(<App />); await ready();
    fireEvent.change(screen.getByRole('textbox', { name: 'Score for SYN-001 in Fraction Check' }), { target: { value: '19' } });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Class selector' }), 'c2');
    expect(screen.getByRole('dialog', { name: 'Discard unsaved scores?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('textbox', { name: 'Score for SYN-001 in Fraction Check' })).toHaveValue('19');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Class selector' }), 'c2'); await user.click(screen.getByRole('button', { name: 'Discard and switch' }));
    expect(await screen.findByRole('textbox', { name: 'Score for SYN-003 in Model Investigation' })).toHaveValue('24');
    expect(screen.getByRole('button', { name: 'Save score changes' })).toBeDisabled();
  });
  it('clears semantically unchanged drafts without submitting a batch', async () => {
    const user = userEvent.setup(); const save = vi.spyOn(api, 'saveScores'); render(<App />); await ready();
    fireEvent.change(screen.getByRole('textbox', { name: 'Score for SYN-001 in Fraction Check' }), { target: { value: '018' } });
    await user.click(screen.getByRole('button', { name: 'Save score changes' }));
    expect(screen.getByRole('status')).toHaveTextContent('No score values changed.'); expect(save).not.toHaveBeenCalled();
  });
  it('retains unsaved edits during a request and prevents a concurrent class change', async () => {
    const user = userEvent.setup(); let resolveSave!: (result: { updated_count: number; gradebook: typeof book }) => void;
    vi.spyOn(api, 'saveScores').mockImplementation(() => new Promise(resolve => { resolveSave = resolve; }));
    render(<App />); await ready(); fireEvent.change(screen.getByRole('textbox', { name: 'Score for SYN-001 in Fraction Check' }), { target: { value: '19' } });
    await user.click(screen.getByRole('button', { name: 'Save score changes' }));
    expect(screen.getByRole('combobox', { name: 'Class selector' })).toBeDisabled(); expect(screen.getByRole('textbox', { name: 'Score for SYN-001 in Fraction Check' })).toBeDisabled();
    resolveSave({ updated_count: 1, gradebook: book });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Class selector' })).toBeEnabled());
  });
  it('recovers a real request-shaped failure through retry', async () => {
    const user = userEvent.setup(); vi.mocked(api.gradebook).mockRejectedValueOnce(new Error('Offline'));
    render(<App />); expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
    await user.click(screen.getByRole('button', { name: 'Retry loading' })); await ready(); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('offers class creation for an empty workspace and selects the saved class', async () => {
    const user = userEvent.setup(); vi.mocked(api.classes).mockResolvedValueOnce([]);
    vi.spyOn(api, 'createClass').mockResolvedValue(book.class);
    render(<App />); expect(await screen.findByText('No classes yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create class' }));
    const dialog = screen.getByRole('dialog', { name: 'Create class' }); await user.type(within(dialog).getByLabelText('Class name'), 'Synthetic Math Lab');
    await user.click(within(dialog).getByRole('button', { name: 'Create class' })); await ready();
    expect(screen.getByRole('heading', { name: 'Synthetic Math Lab', level: 1 })).toBeInTheDocument();
  });
  it('opens saved reports and assessment editors from clear table controls', async () => {
    const user = userEvent.setup(); vi.spyOn(api, 'studentReport').mockResolvedValue(studentReportSchema.parse(fixtures.studentReport));
    render(<App />); await ready(); await user.click(screen.getByRole('button', { name: 'View student report SYN-001' }));
    expect(await screen.findByRole('table', { name: 'Student assessment scores' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    await user.click(screen.getByRole('button', { name: 'Edit assessment Fraction Check' })); expect(screen.getByLabelText('Assessment title')).toHaveValue('Fraction Check');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Create student' })); expect(screen.getByRole('dialog', { name: 'Create student' })).toBeInTheDocument();
  });
});
