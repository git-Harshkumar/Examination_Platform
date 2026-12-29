import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getResultAnswers } from '../../api/exam.api';
import AppShell from '../../component/AppShell';
import { fmtDateTime } from '../../lib/format';

interface AnswerRow {
  question_id: number;
  order_no: number;
  question: string;
  marks: number;
  selected_option_id: number | null;
  selected_answer: string | null;
  correct_option_id: number | null;
  correct_answer: string | null;
  is_correct: boolean;
  marked_for_review: boolean;
  marks_awarded: number;
  answered_at: string | null;
}

interface Sheet {
  exam: { id: number; title: string; negative_marks: number };
  student: { id: number; name: string; email: string };
  result: {
    id: number;
    score: number;
    total_marks: number;
    percentage: string | null;
    submitted_at: string | null;
    created_at: string;
  };
  summary: {
    questions: number;
    answered: number;
    correct: number;
    wrong: number;
    unanswered: number;
    negative_marks: number;
  };
  answers: AnswerRow[];
}

/**
 * One candidate's answer sheet for one examination, for staff review:
 * every question, what they chose, the correct answer and the marks awarded.
 */
const CandidateAnswers = () => {
  const { examId, resultId } = useParams<{ examId: string; resultId: string }>();
  const navigate = useNavigate();

  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  useEffect(() => {
    const load = async () => {
      try {
        const res = await getResultAnswers(examId!, resultId!);
        setSheet(res.data);
      } catch (err: unknown) {
        const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
        setError(message || 'Failed to load this answer sheet.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [examId, resultId]);

  const unansweredLabel = <span className="answer-muted">Not answered</span>;

  return (
    <AppShell active="exams">
      <div className="container">
        <div className="crumbs">
          <button type="button" onClick={() => navigate('/admin')}>
            Examinations
          </button>
          <span>/</span>
          <button type="button" onClick={() => navigate(`/admin/exams/${examId}/results`)}>
            Results
          </button>
          <span>/</span>
          <span>Answer sheet</span>
        </div>

        <div className="page-head">
          <div>
            <h1 className="page-title">{sheet ? sheet.student.name : 'Answer sheet'}</h1>
            <p className="page-sub">
              {sheet
                ? `${sheet.student.email} · ${sheet.exam.title}`
                : 'Loading the candidate’s answers…'}
            </p>
          </div>
          <div className="page-actions">
            <button type="button" className="btn" onClick={() => navigate(`/admin/exams/${examId}/results`)}>
              Back to results
            </button>
          </div>
        </div>

        {error && <div className="notice notice-error">{error}</div>}

        {loading && (
          <div className="loading-state">
            <div className="spinner" />
            Loading the answer sheet…
          </div>
        )}

        {!loading && sheet && (
          <>
            <div className="kpis">
              <div className="kpi">
                <div className="kpi-label">Score</div>
                <div className="kpi-value">
                  {sheet.result.score} / {sheet.result.total_marks}
                </div>
                {Number(sheet.exam.negative_marks) > 0 && (
                  <div className="kpi-note">−{sheet.exam.negative_marks} per wrong answer</div>
                )}
              </div>
              <div className="kpi">
                <div className="kpi-label">Percentage</div>
                <div className="kpi-value">
                  {sheet.result.submitted_at && sheet.result.percentage !== null
                    ? `${sheet.result.percentage}%`
                    : '—'}
                </div>
              </div>
              <div className="kpi">
                <div className="kpi-label">Correct</div>
                <div className="kpi-value">{sheet.summary.correct}</div>
              </div>
              <div className="kpi">
                <div className="kpi-label">Wrong</div>
                <div className="kpi-value">{sheet.summary.wrong}</div>
              </div>
              <div className="kpi">
                <div className="kpi-label">Not answered</div>
                <div className="kpi-value">{sheet.summary.unanswered}</div>
              </div>
            </div>

            {!sheet.result.submitted_at && (
              <div className="notice notice-warn">
                This attempt has not been submitted yet. The sheet shows the answers saved so far.
              </div>
            )}

            <div className="panel">
              <div className="panel-head">
                <span className="panel-title">Answers</span>
                <span className="panel-note">
                  {sheet.result.submitted_at
                    ? `Submitted ${fmtDateTime(sheet.result.submitted_at)}`
                    : `Started ${fmtDateTime(sheet.result.created_at)}`}
                </span>
              </div>

              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th className="mid" style={{ width: 44 }}>#</th>
                      <th style={{ width: '34%' }}>Question</th>
                      <th>Candidate's answer</th>
                      <th>Correct answer</th>
                      <th className="num">Marks</th>
                      <th className="num">Awarded</th>
                      <th>Flag</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheet.answers.map((row, i) => (
                      <tr key={row.question_id} className="answer-row">
                        <td className="mid mono">{i + 1}</td>
                        <td>{row.question}</td>
                        <td>
                          {row.selected_option_id === null ? unansweredLabel : row.selected_answer}
                        </td>
                        <td>{row.correct_answer ?? <span className="answer-muted">Not set</span>}</td>
                        <td className="num">{row.marks}</td>
                        <td className="num">
                          <span
                            style={{
                              fontWeight: 600,
                              color:
                                row.selected_option_id === null
                                  ? 'var(--ink-4)'
                                  : row.is_correct
                                    ? 'var(--ok)'
                                    : 'var(--bad)',
                            }}
                          >
                            {row.marks_awarded > 0 ? `+${row.marks_awarded}` : row.marks_awarded}
                          </span>
                        </td>
                        <td>
                          {row.selected_option_id === null ? (
                            <span className="badge">Not answered</span>
                          ) : row.is_correct ? (
                            <span className="badge badge-ok">Correct</span>
                          ) : (
                            <span className="badge badge-bad">Wrong</span>
                          )}
                          {row.marked_for_review && (
                            <span className="badge badge-warn" style={{ marginLeft: 6 }}>
                              Marked
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4}>
                        {sheet.summary.answered} answered · {sheet.summary.correct} correct ·{' '}
                        {sheet.summary.wrong} wrong · {sheet.summary.unanswered} not answered
                      </td>
                      <td className="num">{sheet.result.total_marks}</td>
                      <td className="num">{sheet.result.score}</td>
                      <td>Total</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
};

export default CandidateAnswers;
