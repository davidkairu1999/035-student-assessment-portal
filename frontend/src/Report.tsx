import { useEffect, useState } from 'react';
import { api, messageFor } from './api';
import type { AssessmentReport, StudentReport } from './api';
import { percentLabel } from './format';
export default function Report({ classId, kind, id }: { classId: string; kind: 'student' | 'assessment'; id: string }) {
  const [data, setData] = useState<StudentReport | AssessmentReport | null>(null);
  const [error, setError] = useState(''); const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setData(null); setError('');
    const pending = kind === 'student' ? api.studentReport(classId, id, controller.signal) : api.assessmentReport(classId, id, controller.signal);
    pending.then(value => { if (!controller.signal.aborted) setData(value); }).catch(caught => { if (!controller.signal.aborted) setError(messageFor(caught)); });
    return () => controller.abort();
  }, [classId, id, kind, version]);
  if (error) return <div className="error" role="alert"><p>{error}</p><button className="secondary" onClick={() => setVersion(v => v + 1)}>Retry report</button></div>;
  if (!data) return <p role="status" className="muted">Loading saved assessment report…</p>;
  const studentReport = 'student' in data;
  return <div className="report"><div className="report-heading"><span className="eyebrow">SAVED SCORE REPORT</span><h3>{studentReport ? data.student.identifier : data.assessment.title}</h3><p>{data.class.name}</p></div><div className="report-metrics"><div><span>Pooled percentage</span><strong>{percentLabel(data.percentage)}</strong></div><div><span>Earned / possible</span><strong>{data.earned_points} / {data.possible_points}</strong></div><div><span>Graded / missing</span><strong>{data.graded_count} / {data.missing_count}</strong></div></div><p className="field-hint">Only graded scores contribute possible points. A saved zero is graded; a missing score is excluded. Percentages round half up to two decimal places.</p>
    <div className="table-scroll" role="region" aria-label="Saved report data" tabIndex={0}><table><caption className="sr-only">{studentReport ? 'Student assessment scores' : 'Assessment student scores'}</caption><thead><tr><th scope="col">{studentReport ? 'Assessment' : 'Student identifier'}</th><th scope="col">Score</th><th scope="col">Maximum</th><th scope="col">Percentage</th></tr></thead><tbody>{studentReport ? data.assessments.map(assessment => <tr key={assessment.assessment_id}><th scope="row">{assessment.title}</th><td>{assessment.points === null ? <span className="missing-badge">Missing</span> : assessment.points}</td><td>{assessment.max_points}</td><td>{percentLabel(assessment.percentage)}</td></tr>) : data.students.map(student => <tr key={student.student_id}><th scope="row">{student.identifier}</th><td>{student.points === null ? <span className="missing-badge">Missing</span> : student.points}</td><td>{data.assessment.max_points}</td><td>{percentLabel(student.percentage)}</td></tr>)}</tbody></table></div>
    {(studentReport ? data.assessments.length : data.students.length) === 0 && <p className="empty">No records to report yet.</p>}
  </div>;
}
