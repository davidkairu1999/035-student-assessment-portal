import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, assessmentReportSchema, gradebookSchema, studentReportSchema, studentSchema } from './api';
import SetupForm from './SetupForm';
import Report from './Report';
import Dialog from './Dialog';
import fixtures from './test-fixtures.json';
const book = gradebookSchema.parse(fixtures.gradebook);
const students = fixtures.students.map(student => studentSchema.parse(student));
const callbacks = () => ({ onSaved: vi.fn(), onCancel: vi.fn(), onBusyChange: vi.fn() });
afterEach(() => vi.restoreAllMocks());

describe('class and assessment setup', () => {
  it('creates a class with trimmed fields and selects its returned identifier', async () => {
    const user = userEvent.setup(); const save = vi.spyOn(api, 'createClass').mockResolvedValue(book.class); const cb = callbacks();
    render(<SetupForm kind="class" book={book} students={students} {...cb} />);
    await user.type(screen.getByLabelText('Class name'), ' Synthetic Geometry '); await user.type(screen.getByLabelText('Class description'), ' Fictional practice ');
    await user.click(screen.getByRole('button', { name: 'Create class' }));
    await waitFor(() => expect(cb.onSaved).toHaveBeenCalledWith('c1')); expect(save).toHaveBeenCalledWith({ name: 'Synthetic Geometry', description: 'Fictional practice' });
    expect(cb.onBusyChange.mock.calls).toEqual([[true], [false]]);
  });
  it('creates only a fictional identifier and leaves enrollment explicit', async () => {
    const user = userEvent.setup(); const save = vi.spyOn(api, 'createStudent').mockResolvedValue(students[0]); const enroll = vi.spyOn(api, 'enroll');
    render(<SetupForm kind="student" book={book} students={students} {...callbacks()} />);
    const input = screen.getByLabelText('Student identifier'); expect(input).toHaveAttribute('pattern', 'SYN-[A-Z0-9-]{1,24}');
    await user.type(input, 'SYN-PRACTICE-01'); await user.click(screen.getByRole('button', { name: 'Create student' }));
    expect(save).toHaveBeenCalledWith('SYN-PRACTICE-01'); expect(enroll).not.toHaveBeenCalled();
  });
  it('lists only unenrolled identifiers and uses the selected existing ID', async () => {
    const user = userEvent.setup(); const enroll = vi.spyOn(api, 'enroll').mockResolvedValue(students[4]);
    render(<SetupForm kind="enrollment" book={book} students={students} {...callbacks()} />);
    const select = screen.getByRole('combobox', { name: 'Student to enroll' }); expect(within(select).getAllByRole('option')).toHaveLength(2);
    await user.selectOptions(select, 's5'); await user.click(screen.getByRole('button', { name: 'Enroll student' })); expect(enroll).toHaveBeenCalledWith('c1', 's5');
  });
  it('has a useful empty enrollment state and supports cancellation', async () => {
    const user = userEvent.setup(); const cb = callbacks();
    render(<SetupForm kind="enrollment" book={book} students={book.students} {...cb} />);
    expect(screen.getByText(/All existing identifiers are enrolled/)).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Enroll student' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Cancel' })); expect(cb.onCancel).toHaveBeenCalled();
  });
  it('validates assessment maximums before sending a create request', async () => {
    const user = userEvent.setup(); const save = vi.spyOn(api, 'saveAssessment');
    render(<SetupForm kind="assessment" book={book} students={students} {...callbacks()} />);
    await user.type(screen.getByLabelText('Assessment title'), 'Pattern Study'); fireEvent.change(screen.getByLabelText('Maximum points'), { target: { value: '12.5' } });
    await user.click(screen.getByRole('button', { name: 'Create assessment' })); expect(await screen.findByRole('alert')).toHaveTextContent('whole number'); expect(save).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Assessment title')).toHaveValue('Pattern Study');
  });
  it('preserves an edited assessment after server rejection and saves corrected fields', async () => {
    const user = userEvent.setup(); const assessment = book.assessments[0];
    const save = vi.spyOn(api, 'saveAssessment').mockRejectedValueOnce(new Error('Maximum below an existing score.')).mockResolvedValue(assessment); const cb = callbacks();
    render(<SetupForm kind="assessment" assessment={assessment} book={book} students={students} {...cb} />);
    fireEvent.change(screen.getByLabelText('Maximum points'), { target: { value: '10' } });
    await user.click(screen.getByRole('button', { name: 'Save assessment' })); expect(await screen.findByRole('alert')).toHaveTextContent('Maximum below');
    expect(screen.getByLabelText('Maximum points')).toHaveValue('10'); expect(cb.onSaved).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Maximum points'), { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText('Assessment date'), { target: { value: '2026-12-03' } });
    await user.click(screen.getByRole('button', { name: 'Save assessment' }));
    await waitFor(() => expect(cb.onSaved).toHaveBeenCalled()); expect(save).toHaveBeenLastCalledWith('c1', { title: 'Fraction Check', max_points: 25, assessed_on: '2026-12-03' }, assessment);
  });
});

describe('saved reports and dialogs', () => {
  it('shows student report denominators with explicit missing scores', async () => {
    vi.spyOn(api, 'studentReport').mockResolvedValue(studentReportSchema.parse(fixtures.studentReport));
    render(<Report classId="c1" kind="student" id="s1" />);
    const table = await screen.findByRole('table', { name: 'Student assessment scores' });
    expect(table).toHaveTextContent('Missing'); expect(table).toHaveTextContent('90.00%'); expect(screen.getByText('80.00%')).toBeInTheDocument();
    expect(screen.getByText('48 / 60')).toBeInTheDocument(); expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
  it('retries a failed assessment report and shows genuine zero percentage', async () => {
    const user = userEvent.setup(); const load = vi.spyOn(api, 'assessmentReport').mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(assessmentReportSchema.parse(fixtures.assessmentReport));
    render(<Report classId="c1" kind="assessment" id="a1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline'); await user.click(screen.getByRole('button', { name: 'Retry report' }));
    expect(await screen.findByRole('table', { name: 'Assessment student scores' })).toHaveTextContent('0.00%'); expect(load).toHaveBeenCalledTimes(2);
  });
  it('reports an empty assessment as ungraded rather than zero percent', async () => {
    vi.spyOn(api, 'assessmentReport').mockResolvedValue(assessmentReportSchema.parse({ ...fixtures.assessmentReport, students: [], earned_points: 0, possible_points: 0, graded_count: 0, missing_count: 0, percentage: null }));
    render(<Report classId="c1" kind="assessment" id="a1" />);
    expect(await screen.findByText('No records to report yet.')).toBeInTheDocument(); expect(screen.getByText('No graded scores')).toBeInTheDocument();
  });
  it('focuses an enrollment select and blocks dialog dismissal while saving', () => {
    const close = vi.fn(); const { rerender } = render(<Dialog title="Enroll" busy onClose={close}><select aria-label="Choice"><option>Student</option></select></Dialog>);
    expect(screen.getByLabelText('Choice')).toHaveFocus(); const dialog = screen.getByRole('dialog');
    const cancel = new Event('cancel', { cancelable: true }); fireEvent(dialog, cancel); expect(cancel.defaultPrevented).toBe(true); expect(close).not.toHaveBeenCalled();
    rerender(<Dialog title="Enroll" onClose={close}><select aria-label="Choice"><option>Student</option></select></Dialog>);
    fireEvent(dialog, new Event('cancel', { cancelable: true })); expect(close).toHaveBeenCalled();
  });
});
