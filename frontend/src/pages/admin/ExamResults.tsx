import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getExamResults, getExamById } from '../../api/exam.api';
import AppShell from '../../component/AppShell';
import { PASS_MARK, fmtDateTime, fmtDuration, pct, scoreTone } from '../../lib/format';

interface Exam {
  title: string;
  duration_mins: number;
  is_published?: boolean;
  questions?: unknown[];
}

interface ExamResult {
  id: number;
  student_name: string;
  student_email: string;
  score: number;
  total_marks: number;
  percentage: string | null;
  submitted_at: string | null;
}

const ExamResults = () => {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();

  const [exam, setExam] = useState<Exam | null>(null);
  const [results, setResults] = useState<ExamResult[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  useEffect(() => {
    const fetchAll = async () => {
      try {
        const [examRes, resultsRes] = await Promise.all([getExamById(examId!), getExamResults(examId!)]);
        setExam(examRes.data.exam);
        setResults(resultsRes.data.results);
      } catch {
        setError('Failed to load results for this examination.');
      } finally {
        setLoading(false);
      }
    };
    fetchAll();
  }, [examId]);

  const submitted = results.filter((r) => r.submitted_at);
  const inProgress = results.length - submitted.length;
  const average = submitted.length
    ? submitted.reduce((sum, r) => sum + pct(r.percentage), 0) / submitted.length
    : 0;
  const passed = submitted.filter((r) => pct(r.percentage) >= PASS_MARK).length;
  const passRate = submitted.length ? (passed / submitted.length) * 100 : 0;

  const bands = [
    { label: '75–100%', test: (p: number) => p >= 75, tone: 'ok' as const },
    { label: '50–74%', test: (p: number) => p >= PASS_MARK && p < 75, tone: 'warn' as const },
    { label: '0–49%', test: (p: number) => p < PASS_MARK, tone: 'bad' as const },
  ].map((band) => ({
    ...band,
    count: submitted.filter((r) => band.test(pct(r.percentage))).length,
  }));
  const maxBand = Math.max(1, ...bands.map((b) => b.count));

  return (
    <AppShell active="exams">
      <div className="container">
        <div className="crumbs">
          <button type="button" onClick={() => navigate('/admin')}>
            Examinations
          </button>
          <span>/</span>
          <span>Results</span>
        </div>

        <div className="page-head">
          <div>
            <h1 className="page-title">{exam ? exam.title : 'Examination results'}</h1>
            <p className="page-sub">
              {exam
                ? `${fmtDuration(exam.duration_mins)} · ${exam.questions?.length ?? 0} questions · ${
                    results.length
                  } submission${results.length === 1 ? '' : 's'}`
                : 'Loading examination details…'}
            </p>
          </div>
          <div className="page-actions">
            <button type="button" className="btn" onClick={() => navigate('/admin')}>
              Back to register
            </button>
          </div>
        </div>

        <div className="kpis">
          <div className="kpi">
            <div className="kpi-label">Attempts</div>
            <div className="kpi-value">{results.length}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Submitted</div>
            <div className="kpi-value">{submitted.length}</div>
            {inProgress > 0 && <div className="kpi-note">{inProgress} in progress</div>}
          </div>
          <div className="kpi">
            <div className="kpi-label">Average score</div>
            <div className="kpi-value">{submitted.length ? `${average.toFixed(1)}%` : '—'}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Pass rate</div>
            <div className="kpi-value">{submitted.length ? `${passRate.toFixed(0)}%` : '—'}</div>
            <div className="kpi-note">Pass mark {PASS_MARK}%</div>
          </div>
        </div>

        {error && <div className="notice notice-error">{error}</div>}

        {loading && (
          <div className="loading-state">
            <div className="spinner" />
            Loading results…
          </div>
        )}

        {!loading && !error && (
          <>
            <div className="panel">
              <div className="panel-head">
                <span className="panel-title">Student results</span>
                <span className="panel-note">Ordered by score, highest first</span>
              </div>

              {results.length === 0 ? (
                <div className="empty-state">
                  <h3>No attempts yet</h3>
                  <p>Results appear as candidates submit this examination.</p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th className="mid" style={{ width: 44 }}>#</th>
                        <th style={{ width: '24%' }}>Candidate</th>
                        <th>Email</th>
                        <th className="num">Score</th>
                        <th className="num">Percentage</th>
                        <th>Result</th>
                        <th>Submitted</th>
                        <th style={{ textAlign: 'right' }}>Answer sheet</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.map((r, i) => {
                        const percentage = pct(r.percentage);
                        const tone = scoreTone(percentage);
                        const toneColor = tone === 'ok' ? '#1c6b3a' : tone === 'warn' ? '#8a5a05' : '#a52a22';
                        return (
                          <tr key={r.id}>
                            <td className="mid mono">{i + 1}</td>
                            <td>
                              <span className="primary-cell">{r.student_name}</span>
                            </td>
                            <td>{r.student_email}</td>
                            <td className="num">
                              {r.score} / {r.total_marks}
                            </td>
                            <td
                              className="num"
                              style={{ color: r.submitted_at ? toneColor : undefined, fontWeight: 600 }}
                            >
                              {r.submitted_at ? `${percentage}%` : '—'}
                            </td>
                            <td>
                              {!r.submitted_at ? (
                                <span className="badge badge-warn">In progress</span>
                              ) : (
                                <span className={percentage >= PASS_MARK ? 'badge badge-ok' : 'badge badge-bad'}>
                                  {percentage >= PASS_MARK ? 'Pass' : 'Fail'}
                                </span>
                              )}
                            </td>
                            <td>{r.submitted_at ? fmtDateTime(r.submitted_at) : '—'}</td>
                            <td>
                              <div className="actions" style={{ justifyContent: 'flex-end' }}>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => navigate(`/admin/exams/${examId}/results/${r.id}`)}
                                  title={
                                    r.submitted_at
                                      ? "Open this candidate's answer sheet"
                                      : 'Open the answers saved so far'
                                  }
                                >
                                  {r.submitted_at ? 'View answers' : 'Saved answers'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={3}>
                          {submitted.length} submitted · {passed} passed · {submitted.length - passed} failed
                        </td>
                        <td className="num" />
                        <td className="num">{submitted.length ? `${average.toFixed(1)}%` : '—'}</td>
                        <td colSpan={3}>Average</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            {submitted.length > 0 && (
              <div className="panel">
                <div className="panel-head">
                  <span className="panel-title">Score distribution</span>
                  <span className="panel-note">Submitted attempts only</span>
                </div>
                <div className="panel-body">
                  <table className="data" style={{ maxWidth: 560 }}>
                    <tbody>
                      {bands.map((band) => (
                        <tr key={band.label}>
                          <td style={{ width: 90, whiteSpace: 'nowrap' }}>{band.label}</td>
                          <td>
                            <div
                              style={{
                                height: 10,
                                background: 'var(--surface-3)',
                                border: '1px solid var(--line-2)',
                                borderRadius: 2,
                                width: '100%',
                              }}
                            >
                              <div
                                style={{
                                  height: '100%',
                                  width: `${(band.count / maxBand) * 100}%`,
                                  background:
                                    band.tone === 'ok'
                                      ? 'var(--ok)'
                                      : band.tone === 'warn'
                                        ? 'var(--warn)'
                                        : 'var(--bad)',
                                }}
                              />
                            </div>
                          </td>
                          <td className="num" style={{ width: 60 }}>
                            {band.count}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
};

export default ExamResults;
