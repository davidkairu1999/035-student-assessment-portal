import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, messageFor } from './api';
import type { Assessment, Gradebook, Student } from './api';
import { parseMaximum } from './format';
export type SetupKind = 'class' | 'student' | 'enrollment' | 'assessment';
export default function SetupForm({ kind, book, students, assessment, onSaved, onCancel, onBusyChange }: {
  kind: SetupKind; book: Gradebook | null; students: Student[]; assessment?: Assessment;
  onSaved: (nextClassId?: string) => void; onCancel: () => void; onBusyChange: (busy: boolean) => void;
}) {
  const available = students.filter(student => !book?.students.some(enrolled => enrolled.id === student.id));
  const [name, setName] = useState(assessment?.title ?? '');
  const [description, setDescription] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [studentId, setStudentId] = useState(available[0]?.id ?? '');
  const [maximum, setMaximum] = useState(String(assessment?.max_points ?? 20));
  const [date, setDate] = useState(assessment?.assessed_on ?? '2026-12-02');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setBusy(true); onBusyChange(true);
    try {
      let nextId: string | undefined;
      if (kind === 'class') nextId = (await api.createClass({ name: name.trim(), description: description.trim() })).id;
      if (kind === 'student') await api.createStudent(identifier.trim());
      if (kind === 'enrollment' && book) await api.enroll(book.class.id, studentId);
      if (kind === 'assessment' && book) await api.saveAssessment(book.class.id, { title: name.trim(), max_points: parseMaximum(maximum), assessed_on: date }, assessment);
      onSaved(nextId);
    } catch (caught) { setError(messageFor(caught)); }
    finally { setBusy(false); onBusyChange(false); }
  }
  const action = kind === 'class' ? 'Create class' : kind === 'student' ? 'Create student' : kind === 'enrollment' ? 'Enroll student' : assessment ? 'Save assessment' : 'Create assessment';
  return <form className="entry-form" onSubmit={submit}>
    {kind === 'class' && <><p className="muted">Create a separate space for fictional assessment records.</p><label>Class name<input autoFocus required maxLength={120} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Synthetic Geometry Lab" /></label><label>Class description<textarea maxLength={500} rows={3} value={description} onChange={e => setDescription(e.target.value)} /></label></>}
    {kind === 'student' && <><p className="muted">Use a fictional identifier only. Create the identifier here, then enroll it in a class.</p><label>Student identifier<input autoFocus required maxLength={28} pattern="SYN-[A-Z0-9-]{1,24}" value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="SYN-PRACTICE-001" aria-describedby="identifier-hint" /></label><p id="identifier-hint" className="field-hint">Start with SYN-, followed by 1–24 uppercase letters, digits, or hyphens. No real names or contact information.</p></>}
    {kind === 'enrollment' && <><p className="muted">Add an existing fictional identifier to {book?.class.name}.</p>{available.length ? <label>Student to enroll<select autoFocus aria-label="Student to enroll" value={studentId} onChange={e => setStudentId(e.target.value)}>{available.map(student => <option key={student.id} value={student.id}>{student.identifier}</option>)}</select></label> : <p className="empty">All existing identifiers are enrolled. Create a student identifier first.</p>}</>}
    {kind === 'assessment' && <><p className="muted">{assessment ? 'Existing scores remain attached. The maximum cannot be lower than a saved score.' : `Add a new assessment to ${book?.class.name}. Scores begin as missing.`}</p><label>Assessment title<input autoFocus required maxLength={120} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Pattern Study" /></label><div className="form-grid"><label>Maximum points<input required inputMode="numeric" value={maximum} onChange={e => setMaximum(e.target.value)} aria-describedby="maximum-hint" /></label><label>Assessment date<input required type="date" value={date} onChange={e => setDate(e.target.value)} /></label></div><p id="maximum-hint" className="field-hint">Whole points from 1 to 1,000. Percentages use the points available for graded assessments only.</p></>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="form-actions"><button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button><button disabled={busy || kind === 'enrollment' && !available.length}>{busy ? 'Saving…' : action}</button></div>
  </form>;
}
