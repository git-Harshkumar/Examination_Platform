import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getMyResultById } from '../../api/exam.api';
import AppShell from '../../component/AppShell';
import ExamResultDetailView, {
  type ResultResponseItem,
  type ResultSummary,
} from '../../component/ExamResultDetailView';

const ResultDetail = () => {
  const { resultId } = useParams<{ resultId: string }>();
  const navigate = useNavigate();

  const [result, setResult] = useState<ResultSummary | null>(null);
  const [responses, setResponses] = useState<ResultResponseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchResult = async () => {
      try {
        const res = await getMyResultById(Number(resultId));
        setResult(res.data.result);
        setResponses(res.data.responses ?? []);
      } catch {
        setError('Failed to load this result. Go back and try again.');
      } finally {
        setLoading(false);
      }
    };
    fetchResult();
  }, [resultId]);

  return (
    <AppShell active="results">
      <div className="container">
        <div className="crumbs">
          <button type="button" onClick={() => navigate('/student/results')}>
            My results
          </button>
          <span>/</span>
          <span>Answer sheet</span>
        </div>

        {loading && (
          <div className="loading-state">
            <div className="spinner" />
            Loading the answer sheet…
          </div>
        )}

        {!loading && (error || !result) && (
          <>
            <div className="notice notice-error">{error || 'Result not found.'}</div>
            <button type="button" className="btn" onClick={() => navigate('/student')}>
              Back to examinations
            </button>
          </>
        )}

        {!loading && result && (
          <ExamResultDetailView
            result={result}
            responses={responses}
            onAllResults={() => navigate('/student/results')}
            onDashboard={() => navigate('/student')}
          />
        )}
      </div>
    </AppShell>
  );
};

export default ResultDetail;
