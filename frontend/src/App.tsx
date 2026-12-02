import { useEffect, useState } from 'react';
import { api, messageFor } from './api';
import type { Assessment, Classroom, Gradebook, Student } from './api';
import { dateLabel, percentLabel, scoreChanges } from './format';
import Dialog from './Dialog';
import GradebookTable from './GradebookTable';
import SetupForm from './SetupForm';
import type { SetupKind } from './SetupForm';
import Report from './Report';

type Setup = { kind: SetupKind; assessment?: Assessment };
type ReportSelection = { kind: 'student' | 'assessment'; classId: string; id: string };
function BrandMark() { return <svg width="30" height="30" viewBox="0 0 30 30" fill="none" aria-hidden="true"><path d="M5 23V7l10 9L25 7v16M5 7l10 9 10-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /><path d="M15 16v8" stroke="currentColor" strokeWidth="2.5" /></svg>; }

export default function App() {
  const [classes, setClasses] = useState<Classroom[]>([]); const [students, setStudents] = useState<Student[]>([]);
  const [classId, setClassId] = useState(''); const [book, setBook] = useState<Gradebook | null>(null);
  const [metadataLoading, setMetadataLoading] = useState(true); const [bookLoading, setBookLoading] = useState(false);
  const [metadataError, setMetadataError] = useState(''); const [bookError, setBookError] = useState('');
  const [version, setVersion] = useState(0); const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState(''); const [saving, setSaving] = useState(false); const [notice, setNotice] = useState('');
  const [setup, setSetup] = useState<Setup | null>(null); const [modalBusy, setModalBusy] = useState(false);
  const [report, setReport] = useState<ReportSelection | null>(null); const [switchTo, setSwitchTo] = useState<string | null>(null);
  const dirtyCount = Object.keys(drafts).length;
  const working = metadataLoading || bookLoading || saving;
  const setupDisabled = working || dirtyCount > 0;
  useEffect(() => {
    const controller = new AbortController(); setMetadataLoading(true); setMetadataError('');
    Promise.all([api.classes(controller.signal), api.students(controller.signal)]).then(([nextClasses, nextStudents]) => {
      if (controller.signal.aborted) return;
      setClasses(nextClasses); setStudents(nextStudents); setClassId(current => current || nextClasses[0]?.id || '');
    }).catch(caught => { if (!controller.signal.aborted) setMetadataError(messageFor(caught)); }).finally(() => { if (!controller.signal.aborted) setMetadataLoading(false); });
    return () => controller.abort();
  }, [version]);
  useEffect(() => {
    if (!classId) { setBook(null); return; }
    const controller = new AbortController(); setBookLoading(true); setBookError('');
    api.gradebook(classId, controller.signal).then(result => { if (!controller.signal.aborted) setBook(result); }).catch(caught => { if (!controller.signal.aborted) setBookError(messageFor(caught)); }).finally(() => { if (!controller.signal.aborted) setBookLoading(false); });
    return () => controller.abort();
  }, [classId, version]);
  useEffect(() => {
    if (!dirtyCount) return;
    const protectDraft = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', protectDraft); return () => window.removeEventListener('beforeunload', protectDraft);
  }, [dirtyCount]);
  function selectClass(nextId: string) {
    if (nextId === classId) return;
    if (dirtyCount) { setSwitchTo(nextId); return; }
    setClassId(nextId); setSaveError(''); setNotice('');
  }
  function editScore(key: string, value: string, saved: number | null) {
    setDrafts(current => { const next = { ...current }; if (value === (saved === null ? '' : String(saved))) delete next[key]; else next[key] = value; return next; });
    setSaveError(''); setNotice('');
  }
  async function saveScores() {
    if (!book) return;
    setSaveError(''); setSaving(true);
    try {
      const changes = scoreChanges(book, drafts);
      if (!changes.length) { setDrafts({}); setNotice('No score values changed.'); return; }
      const result = await api.saveScores(book.class.id, changes);
      setBook(result.gradebook); setDrafts({}); setNotice(`${result.updated_count} score ${result.updated_count === 1 ? 'change' : 'changes'} saved together.`);
    } catch (caught) { setSaveError(messageFor(caught)); }
    finally { setSaving(false); }
  }
  function savedSetup(nextClassId?: string) {
    setNotice(setup?.kind === 'student' ? 'Fictional identifier created. Enroll it in a class when ready.' : setup?.kind === 'enrollment' ? 'Student enrolled.' : setup?.kind === 'class' ? 'Class created.' : 'Assessment saved.');
    setSetup(null); if (nextClassId) setClassId(nextClassId); setVersion(value => value + 1);
  }
  const selectedClass = classes.find(item => item.id === classId);
  const visibleBook = book && book.class.id === classId && !bookLoading && !bookError ? book : null;
  const setupTitle = setup?.kind === 'class' ? 'Create class' : setup?.kind === 'student' ? 'Create student' : setup?.kind === 'enrollment' ? 'Enroll student' : setup?.assessment ? 'Edit assessment' : 'Create assessment';
  return <div className="app-shell"><a className="skip-link" href="#main">Skip to content</a>
    <header className="topbar"><a className="brand" href="#main"><span className="brand-icon"><BrandMark /></span><span>meridian<span className="brand-dot">.</span></span></a><nav aria-label="Workspace navigation"><a className="active" href="#gradebook">Gradebook</a><a href="#roster">Roster</a><a href="#assessments">Assessments</a></nav><span className="synthetic-badge"><span />Synthetic workspace</span></header>
    <div className="workspace-layout"><aside className="sidebar"><p className="eyebrow">YOUR WORKSPACE</p><h2>Classes</h2><label>Class selector<select aria-label="Class selector" value={classId} disabled={working || !classes.length} onChange={e => selectClass(e.target.value)}>{classes.length ? classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>) : <option value="">No classes yet</option>}</select></label><button className="sidebar-create secondary" disabled={setupDisabled || Boolean(metadataError)} onClick={() => setSetup({ kind: 'class' })}><span aria-hidden="true">+</span> Create class</button>
      <div className="class-context"><span className="context-icon" aria-hidden="true">▤</span><h3>{selectedClass?.name ?? 'A place to begin'}</h3><p>{selectedClass?.description || 'Create a class, enroll fictional identifiers, and build an assessment record.'}</p><span className="context-tag">POINTS-BASED GRADEBOOK</span></div>
      <div className="sidebar-note"><span className="eyebrow">A CLEARER RECORD</span><strong>Missing is different from zero.</strong><p>Only graded assessments contribute to possible points. Every saved zero stays in the calculation.</p></div><div className="workspace-footer"><span className="avatar">M</span><div><strong>Practice workspace</strong><span>Fictional identifiers only</span></div></div>
    </aside>
    <main id="main"><div className="breadcrumb">Workspace <span>/</span> Classes <span>/</span> <strong>{selectedClass?.name ?? 'New class'}</strong></div><div className="page-heading"><div><p className="eyebrow">ASSESSMENT WORKSPACE</p><h1>{selectedClass?.name ?? 'Your next class starts here.'}</h1><p>One clear view of scores, missing work, and class progress.</p></div><button disabled={setupDisabled || !visibleBook} onClick={() => setSetup({ kind: 'assessment' })}><span aria-hidden="true">+</span> Create assessment</button></div>
      <div className="status-line" role="status" aria-live="polite">{metadataLoading || bookLoading ? 'Loading your assessment workspace…' : notice}</div>
      {(metadataError || bookError) && <div role="alert" className="error error-panel"><strong>We couldn’t load this workspace.</strong><p>{metadataError || bookError}</p><button className="secondary" onClick={() => setVersion(value => value + 1)}>Retry loading</button></div>}
      {!metadataLoading && !classes.length && !metadataError && <div className="panel empty"><strong>No classes yet</strong><p>Create a class to begin with fictional identifiers and assessment scores.</p></div>}
      {visibleBook && <><section className="metrics" aria-label="Class performance summary"><article className="metric"><span>Enrolled students</span><strong>{visibleBook.summary.student_count}</strong><small>Fictional identifiers</small></article><article className="metric"><span>Assessments</span><strong>{visibleBook.summary.assessment_count}</strong><small>Whole-point score entry</small></article><article className="metric"><span>Graded scores</span><strong>{visibleBook.summary.graded_count}<span className="metric-denominator"> / {visibleBook.summary.graded_count + visibleBook.summary.missing_count}</span></strong><small>{visibleBook.summary.missing_count} missing scores</small></article><article className="metric featured"><span>Pooled class percentage</span><strong>{percentLabel(visibleBook.summary.percentage)}</strong><small>{visibleBook.summary.earned_points} earned / {visibleBook.summary.possible_points} possible graded points</small></article></section>
      <section className="panel gradebook-panel" id="gradebook" aria-labelledby="gradebook-title"><div className="section-heading"><div><p className="eyebrow">EVERY SCORE, IN CONTEXT</p><h2 id="gradebook-title">Class gradebook</h2></div><span className="saved-badge">{dirtyCount ? `${dirtyCount} unsaved ${dirtyCount === 1 ? 'cell' : 'cells'}` : 'All changes saved'}</span></div><div className="gradebook-intro"><p id="score-rules">Enter whole points from 0 to the assessment maximum. Leave a cell blank for <strong>Missing</strong>.</p><span className="legend"><i /> Unsaved change</span></div>
      {(!visibleBook.students.length || !visibleBook.assessments.length) && <div className="empty"><strong>{!visibleBook.students.length ? 'No students enrolled' : 'No assessments yet'}</strong><p>Enroll a fictional identifier and create an assessment to enter scores.</p></div>}
      <GradebookTable book={visibleBook} drafts={drafts} busy={saving} onChange={editScore} onStudentReport={id => setReport({ classId, kind: 'student', id })} onAssessmentReport={id => setReport({ classId, kind: 'assessment', id })} />
      <div className="gradebook-footer"><p>Totals and reports show saved scores. Blank excludes possible points; zero includes them.</p><div className="score-actions"><button className="secondary" disabled={!dirtyCount || saving} onClick={() => { setDrafts({}); setSaveError(''); setNotice('Unsaved score changes discarded.'); }}>Discard score changes</button><button disabled={!dirtyCount || saving} onClick={saveScores}>{saving ? 'Saving together…' : 'Save score changes'}</button></div></div>{saveError && <p className="error score-error" role="alert">{saveError} Your edits are still here.</p>}
      </section>
      <section className="calculation-note" aria-label="How percentages are calculated"><span className="formula-icon" aria-hidden="true">%</span><div><strong>Points tell the whole story.</strong><p>Class percentage = pooled earned points ÷ possible points for graded scores. Missing scores are excluded; percentages round half up to two decimal places.</p></div><span className="formula-example">{visibleBook.summary.earned_points} / {visibleBook.summary.possible_points}<strong>{percentLabel(visibleBook.summary.percentage)}</strong></span></section>
      {dirtyCount > 0 && <p className="field-hint pending-note">Save or discard score changes before changing the roster or assessments.</p>}
      <div className="management-grid"><section className="panel" id="roster" aria-labelledby="roster-title"><div className="section-heading"><div><p className="eyebrow">CLASS MEMBERS</p><h2 id="roster-title">Student roster <span className="count">{visibleBook.students.length}</span></h2></div></div><p className="small muted">Identifiers can be enrolled in more than one class.</p><div className="roster-list">{visibleBook.students.map(student => <div key={student.id}><span className="student-avatar" aria-hidden="true">S</span><strong>{student.identifier}</strong><button className="text-button" aria-label={`View report for student ${student.identifier}`} onClick={() => setReport({ classId, kind: 'student', id: student.id })}>View report <span aria-hidden="true">↗</span></button></div>)}</div>{!visibleBook.students.length && <p className="empty">This class has no enrolled identifiers.</p>}<div className="management-actions"><button className="secondary" disabled={setupDisabled} onClick={() => setSetup({ kind: 'enrollment' })}>Enroll student</button><button className="text-button" disabled={setupDisabled} onClick={() => setSetup({ kind: 'student' })}>Create student</button></div><p className="small muted">{students.length} fictional identifiers in this workspace.</p></section>
      <section className="panel" id="assessments" aria-labelledby="assessments-title"><div className="section-heading"><div><p className="eyebrow">ASSESSMENT SETUP</p><h2 id="assessments-title">Assessment library</h2></div></div><div className="assessment-list">{visibleBook.assessments.map((assessment, index) => <article key={assessment.id}><span className="assessment-number">{String(index + 1).padStart(2, '0')}</span><div><h3>{assessment.title}</h3><p>{dateLabel(assessment.assessed_on)} · {assessment.max_points} possible points</p></div><button className="text-button" disabled={setupDisabled} aria-label={`Edit assessment ${assessment.title}`} onClick={() => setSetup({ kind: 'assessment', assessment })}>Edit</button></article>)}</div>{!visibleBook.assessments.length && <p className="empty">Add an assessment to define its date and maximum points.</p>}<p className="field-hint">Open an assessment title in the gradebook for its saved score report.</p></section></div>
      </>}
      <footer><span>Synthetic records for software practice. No real student data.</span><span>Project 035 · Student Assessment Portal</span></footer>
    </main></div>
    {setup && <Dialog title={setupTitle} busy={modalBusy} onClose={() => setSetup(null)}><SetupForm kind={setup.kind} assessment={setup.assessment} book={book} students={students} onBusyChange={setModalBusy} onCancel={() => setSetup(null)} onSaved={savedSetup} /></Dialog>}
    {report && <Dialog title={report.kind === 'student' ? 'Student report' : 'Assessment report'} onClose={() => setReport(null)}><Report {...report} /></Dialog>}
    {switchTo && <Dialog title="Discard unsaved scores?" onClose={() => setSwitchTo(null)}><p className="confirm-copy">You have {dirtyCount} unsaved score {dirtyCount === 1 ? 'cell' : 'cells'} in {selectedClass?.name}. Switching classes will discard these edits.</p><div className="form-actions"><button className="secondary" onClick={() => setSwitchTo(null)}>Keep editing</button><button onClick={() => { setDrafts({}); setSaveError(''); setClassId(switchTo); setSwitchTo(null); setNotice('Unsaved edits discarded. Class changed.'); }}>Discard and switch</button></div></Dialog>}
  </div>;
}
