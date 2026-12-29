import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getMyResults } from '../../api/exam.api';
import AppShell from '../../component/AppShell';
import { PASS_MARK, fmtDateTime, fmtDuration, pct, scoreTone } from '../../lib/format';

interface Result {
  id: number;
  score: number;
  total_marks: number;
  percentage: string;
  submitted_at: string | null;
  exam_title: string;
  duration_mins: number;
}

const Results = () => {
  const navigate = useNavigate();

  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  useEffect(() => {
    const fetchResults = async () => {
      try {
        const res = await getMyResults();
        setResults(res.data.results);
      } catch {
        setError('Failed to load results. Check that the API is reachable and try again.');
      } finally {
        setLoading(false);
      }
    };
    fetchResults();
  }, []);

  const submitted = results.filter((r) => r.submitted_at);
  const best = submitted.reduce((max, r) => Math.max(max, pct(r.percentage)), 0);
  const average = submitted.length
    ? submitted.reduce((sum, r) => sum + pct(r.percentage), 0) / submitted.length
    : 0;
  const passed = submitted.filter((r) => pct(r.percentage) >= PASS_MARK).length;

  return (
    <AppShell active="results">
      <div className="container">
        <div className="page-head">
          <div>
            <h1 className="page-title">My results</h1>
            <p className="page-sub">Marks and answer sheets for examinations you have submitted.</p>
          </div>
          <div className="page-actions">
            <button type="button" className="btn" onClick={() => navigate('/student')}>
              Back to examinations
            </button>
          </div>
        </div>

        <div className="kpis">
          <div className="kpi">
            <div className="kpi-label">Submitted papers</div>
            <div className="kpi-value">{submitted.length}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Passed</div>
            <div className="kpi-value">{passed}</div>
            <div className="kpi-note">Pass mark {PASS_MARK}%</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Average score</div>
            <div className="kpi-value">{average ? `${average.toFixed(1)}%` : '—'}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Best score</div>
            <div className="kpi-value">{best ? `${best}%` : '—'}</div>
          </div>
        </div>

        {error && <div className="notice notice-error">{error}</div>}

        <div className="panel">
          <div className="panel-head">
            <span className="panel-title">Result statement</span>
            <span className="panel-note">Most recent submission first</span>
          </div>

          {loading && (
            <div className="loading-state">
              <div className="spinner" />
              Loading results…
            </div>
          )}

          {!loading && !error && results.length === 0 && (
            <div className="empty-state">
              <h3>No results yet</h3>
              <p>Results appear here after you submit an examination.</p>
              <button type="button" className="btn btn-primary" onClick={() => navigate('/student')}>
                View examinations
              </button>
            </div>
          )}

          {!loading && results.length > 0 && (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th style={{ width: '32%' }}>Examination</th>
                    <th>Submitted on</th>
                    <th className="mid">Duration</th>
                    <th className="num">Marks</th>
                    <th className="num">Percentage</th>
                    <th>Result</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r) => {
                    const percentage = pct(r.percentage);
                    const tone = scoreTone(percentage);
                    const toneColor = tone === 'ok' ? '#1c6b3a' : tone === 'warn' ? '#8a5a05' : '#a52a22';
                    return (
                      <tr key={r.id}>
                        <td>
                          <span className="primary-cell">{r.exam_title}</span>
                        </td>
                        <td>{r.submitted_at ? fmtDateTime(r.submitted_at) : <span className="badge badge-warn">In progress</span>}</td>
                        <td className="mid">{fmtDuration(r.duration_mins)}</td>
                        <td className="num">
                          {r.score} / {r.total_marks}
                        </td>
                        <td className="num" style={{ color: r.submitted_at ? toneColor : undefined, fontWeight: 600 }}>
                          {r.submitted_at ? `${percentage}%` : '—'}
                        </td>
                        <td>
                          {r.submitted_at ? (
                            <span className={percentage >= PASS_MARK ? 'badge badge-ok' : 'badge badge-bad'}>
                              {percentage >= PASS_MARK ? 'Pass' : 'Fail'}
                            </span>
                          ) : (
                            <span className="badge">Not submitted</span>
                          )}
                        </td>
                        <td>
                          <div className="actions">
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => navigate(`/student/results/${r.id}`)}
                            >
                              View answer sheet
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
};

export default Results;
