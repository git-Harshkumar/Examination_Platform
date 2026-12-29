import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { getAvailableExams } from '../../api/exam.api';
import AppShell from '../../component/AppShell';
import { fmtDateTime, fmtDuration } from '../../lib/format';

interface Exam {
  id: number;
  title: string;
  description: string;
  duration_mins: number;
  starts_at: string;
  ends_at: string;
  total_questions: number;
  total_marks: number;
  result_id: number | null;
  submitted_at: string | null;
  negative_marks?: number;
  shuffle_questions?: boolean;
  /** Computed by the API: 'open' | 'upcoming' | 'closed'. */
  window_status?: 'open' | 'upcoming' | 'closed';
}

type ExamState = 'completed' | 'in-progress' | 'available' | 'upcoming' | 'closed';

const StudentDashboard = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  useEffect(() => {
    const fetchExams = async () => {
      try {
        const res = await getAvailableExams();
        setExams(res.data.exams);
      } catch {
        setError('Failed to load examinations. Check that the API is reachable and try again.');
      } finally {
        setLoading(false);
      }
    };
    fetchExams();
  }, []);

  /**
   * A submitted attempt is always "completed". Otherwise the examination's own
   * window decides: a closed paper stays in the list, marked closed, instead of
   * disappearing.
   */
  const stateOf = (exam: Exam): ExamState => {
    if (exam.submitted_at) return 'completed';
    if (exam.window_status === 'closed') return 'closed';
    if (exam.result_id) return 'in-progress';
    if (exam.window_status === 'upcoming') return 'upcoming';
    return 'available';
  };

  const counts = {
    open: exams.filter((e) => stateOf(e) === 'available' || stateOf(e) === 'in-progress').length,
    inProgress: exams.filter((e) => stateOf(e) === 'in-progress').length,
    completed: exams.filter((e) => stateOf(e) === 'completed').length,
    closed: exams.filter((e) => stateOf(e) === 'closed').length,
    upcoming: exams.filter((e) => stateOf(e) === 'upcoming').length,
  };
  // Share of the published papers that can be attempted right now (meter only).
  const openShare = exams.length > 0 ? Math.round((counts.open / exams.length) * 100) : 0;

  const statusBadge = (state: ExamState) => {
    if (state === 'completed') return <span className="badge badge-ok">Completed</span>;
    if (state === 'in-progress') return <span className="badge badge-warn">In progress</span>;
    if (state === 'upcoming') return <span className="badge">Opens later</span>;
    if (state === 'closed') return <span className="badge badge-bad">Closed</span>;
    return <span className="badge badge-info">Available</span>;
  };

  return (
    <AppShell active="exams">
      <div className="container">
        <div className="page-head">
          <div>
            <h1 className="page-title">Examinations</h1>
            <p className="page-sub">
              Scheduled examinations open to {user?.name ?? 'you'}. Read the instructions on the start screen before
              beginning.
            </p>
          </div>
          <div className="page-actions">
            <button type="button" className="btn" onClick={() => navigate('/student/results')}>
              My results
            </button>
          </div>
        </div>

        <section className="stat-band" aria-label="Examination summary">
          <div className="stat-hero">
            <div className="stat-label">Open now</div>
            <div className="stat-hero-line">
              <span className="stat-hero-value">{counts.open}</span>
              <span className="stat-hero-of">of {exams.length} papers</span>
            </div>
            <div className="meter" aria-hidden="true">
              <span style={{ width: `${openShare}%` }} />
            </div>
            <div className="stat-foot">
              {counts.closed} closed · {counts.upcoming} opening later
            </div>
          </div>

          <div className="stat-grid">
            <div className="stat">
              <span className="stat-label">Examinations</span>
              <span className="stat-value">{exams.length}</span>
              <span className="stat-note">Published to you</span>
            </div>
            <div className="stat">
              <span className="stat-label">In progress</span>
              <span className="stat-value">{counts.inProgress}</span>
              <span className="stat-note">Attempts you can resume</span>
            </div>
            <div className="stat">
              <span className="stat-label">Completed</span>
              <span className="stat-value">{counts.completed}</span>
              <span className="stat-note">Submitted and marked</span>
            </div>
          </div>
        </section>

        {error && <div className="notice notice-error">{error}</div>}

        <div className="panel">
          <div className="panel-head">
            <span className="panel-title">Examination list</span>
            <span className="panel-note">Includes papers whose window has closed</span>
          </div>

          {loading && (
            <div className="loading-state">
              <div className="spinner" />
              Loading examinations…
            </div>
          )}

          {!loading && !error && exams.length === 0 && (
            <div className="empty-state">
              <h3>No examinations available</h3>
              <p>Nothing is published to you at the moment. Examinations appear here once staff publish them.</p>
            </div>
          )}

          {!loading && exams.length > 0 && (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th style={{ width: '34%' }}>Examination</th>
                    <th className="mid">Duration</th>
                    <th className="mid">Questions</th>
                    <th className="mid">Max marks</th>
                    <th>Opens / closes</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {exams.map((exam) => {
                    const state = stateOf(exam);
                    return (
                      <tr key={exam.id}>
                        <td>
                          <span className="primary-cell">{exam.title}</span>
                          {exam.description && <span className="sub-cell">{exam.description}</span>}
                        </td>
                        <td className="mid">{fmtDuration(exam.duration_mins)}</td>
                        <td className="mid">{exam.total_questions ?? 0}</td>
                        <td className="mid">
                          {exam.total_marks ?? 0}
                          {Number(exam.negative_marks || 0) > 0 && (
                            <span className="sub-cell">−{exam.negative_marks} per wrong</span>
                          )}
                        </td>
                        <td>
                          <span style={{ display: 'block', whiteSpace: 'nowrap' }}>
                            {fmtDateTime(exam.starts_at)}
                          </span>
                          <span className="sub-cell" style={{ whiteSpace: 'nowrap' }}>
                            to {fmtDateTime(exam.ends_at)}
                          </span>
                        </td>
                        <td>{statusBadge(state)}</td>
                        <td>
                          <div className="actions">
                            {state === 'completed' && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() =>
                                  exam.result_id != null
                                    ? navigate(`/student/results/${exam.result_id}`)
                                    : navigate('/student/results')
                                }
                              >
                                View result
                              </button>
                            )}
                            {(state === 'available' || state === 'in-progress') && (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => navigate(`/student/exams/${exam.id}`)}
                              >
                                {state === 'in-progress' ? 'Resume examination' : 'Start examination'}
                              </button>
                            )}
                            {state === 'upcoming' && (
                              <button type="button" className="btn btn-sm" disabled>
                                Opens {fmtDateTime(exam.starts_at)}
                              </button>
                            )}
                            {state === 'closed' && (
                              <button type="button" className="btn btn-sm" disabled>
                                {exam.result_id ? 'Attempt not submitted' : 'Window closed'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="panel-foot" style={{ justifyContent: 'space-between' }}>
            <span className="panel-note">
              Answers are saved as you select them, so a refresh or a dropped connection does not lose progress. The
              examination still submits automatically when the timer reaches zero.
            </span>
          </div>
        </div>
      </div>
    </AppShell>
  );
};

export default StudentDashboard;
