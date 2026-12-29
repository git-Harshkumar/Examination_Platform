import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { getAllExams, deleteExam, togglePublish } from '../../api/exam.api';
import AppShell from '../../component/AppShell';
import { fmtDateTime, fmtDuration } from '../../lib/format';

type Exam = {
  id: number;
  title: string;
  description?: string;
  total_questions: number;
  duration_mins: number;
  total_attempts?: number;
  is_published: boolean;
  starts_at: string;
  ends_at: string;
};

const AdminDashboard = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  const fetchExams = async () => {
    try {
      const res = await getAllExams();
      setExams(res.data.exams);
    } catch {
      setError('Failed to load examinations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchExams();
  }, []);

  const handleDelete = async (examId: number) => {
    if (!window.confirm('Delete this examination? This cannot be undone.')) return;
    try {
      await deleteExam(examId);
      setExams((prev) => prev.filter((e) => e.id !== examId));
    } catch {
      alert('Failed to delete examination');
    }
  };

  const handleTogglePublish = async (examId: number) => {
    try {
      const res = await togglePublish(examId);
      setExams((prev) =>
        prev.map((e) => (e.id === examId ? { ...e, is_published: res.data.is_published } : e))
      );
    } catch {
      alert('Failed to update examination status');
    }
  };

  const published = exams.filter((e) => e.is_published).length;
  const drafts = exams.length - published;
  const attempts = exams.reduce((sum, e) => sum + Number(e.total_attempts || 0), 0);

  return (
    <AppShell active="exams">
      <div className="container">
        <div className="page-head">
          <div>
            <h1 className="page-title">Examinations</h1>
            <p className="page-sub">
              Examination record for {user?.name ?? 'this account'}. Publish a paper to release it to candidates.
            </p>
          </div>
          <div className="page-actions">
            <button type="button" className="btn btn-primary" onClick={() => navigate('/admin/exams/create')}>
              Create examination
            </button>
          </div>
        </div>

        <div className="kpis">
          <div className="kpi">
            <div className="kpi-label">Examinations</div>
            <div className="kpi-value">{exams.length}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Published</div>
            <div className="kpi-value">{published}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Drafts</div>
            <div className="kpi-value">{drafts}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Attempts recorded</div>
            <div className="kpi-value">{attempts}</div>
          </div>
        </div>

        {error && <div className="notice notice-error">{error}</div>}

        <div className="panel">
          <div className="panel-head">
            <span className="panel-title">Examination register</span>
            <span className="panel-note">Newest first</span>
          </div>

          {loading && (
            <div className="loading-state">
              <div className="spinner" />
              Loading examinations…
            </div>
          )}

          {!loading && !error && exams.length === 0 && (
            <div className="empty-state">
              <h3>No examinations yet</h3>
              <p>Create an examination, add its questions, then publish it to candidates.</p>
              <button type="button" className="btn btn-primary" onClick={() => navigate('/admin/exams/create')}>
                Create examination
              </button>
            </div>
          )}

          {!loading && exams.length > 0 && (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th style={{ width: '30%' }}>Examination</th>
                    <th className="mid">Questions</th>
                    <th className="mid">Duration</th>
                    <th>Opens / closes</th>
                    <th className="num">Attempts</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right', width: 320 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {exams.map((exam) => (
                    <tr key={exam.id}>
                      <td>
                        <span className="primary-cell">{exam.title}</span>
                        {exam.description && <span className="sub-cell">{exam.description}</span>}
                      </td>
                      <td className="mid">{exam.total_questions}</td>
                      <td className="mid">{fmtDuration(exam.duration_mins)}</td>
                      <td>
                        <span style={{ display: 'block', whiteSpace: 'nowrap' }}>{fmtDateTime(exam.starts_at)}</span>
                        <span className="sub-cell" style={{ whiteSpace: 'nowrap' }}>
                          to {fmtDateTime(exam.ends_at)}
                        </span>
                      </td>
                      <td className="num">{exam.total_attempts ?? 0}</td>
                      <td>
                        <span className={exam.is_published ? 'badge badge-ok' : 'badge'}>
                          {exam.is_published ? 'Published' : 'Draft'}
                        </span>
                      </td>
                      <td>
                        <div className="actions">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => handleTogglePublish(exam.id)}
                          >
                            {exam.is_published ? 'Unpublish' : 'Publish'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => navigate(`/admin/exams/${exam.id}/edit`)}
                          >
                            Edit paper
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => navigate(`/admin/exams/${exam.id}/results`)}
                          >
                            Results
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => handleDelete(exam.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
};

export default AdminDashboard;
