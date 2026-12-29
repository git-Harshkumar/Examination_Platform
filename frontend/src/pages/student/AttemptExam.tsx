import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { startExam, saveAnswer, submitExam, getMyResultById, type SavedAnswer } from '../../api/exam.api';
import AppShell from '../../component/AppShell';
import ExamResultDetailView, {
  type ResultResponseItem,
  type ResultSummary,
} from '../../component/ExamResultDetailView';
import { fmtClock, fmtDuration } from '../../lib/format';

interface Option { id: number; content: string; }
interface Question {
  id: number;
  content: string;
  type: string;
  marks: number;
  order_no: number;
  options: Option[];
}
interface ExamInfo {
  id: number;
  title: string;
  duration_mins: number;
  negative_marks?: number;
  shuffle_questions?: boolean;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const apiMessage = (err: unknown, fallback: string) => {
  const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
  return message || fallback;
};

const AttemptExam = () => {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [exam, setExam] = useState<ExamInfo | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [marked, setMarked] = useState<number[]>([]);
  const [resultId, setResultId] = useState<number | null>(null);
  const [current, setCurrent] = useState<number>(0);
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [timerStarted, setTimerStarted] = useState<boolean>(false);
  const [timeExpired, setTimeExpired] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);

  // Per-question saving
  const [pendingSaves, setPendingSaves] = useState<number>(0);
  const [saveError, setSaveError] = useState<string>('');
  const [savedCount, setSavedCount] = useState<number>(0);
  const [resumed, setResumed] = useState<boolean>(false);
  const resultIdRef = useRef<number | null>(null);
  // One chain for every save, so two quick clicks on the same question reach
  // the server in the order they were made and the last one wins.
  const saveChain = useRef<Promise<unknown>>(Promise.resolve());
  const pendingRef = useRef<number>(0);

  // Post-submission state
  const [submitted, setSubmitted] = useState<boolean>(false);
  const [finalScore, setFinalScore] = useState<number>(0);
  const [resultDetail, setResultDetail] = useState<ResultSummary | null>(null);
  const [resultResponses, setResultResponses] = useState<ResultResponseItem[]>([]);
  const [loadingResult, setLoadingResult] = useState<boolean>(false);

  const autoSubmittedRef = useRef(false);

  // ── Save one answer (or the review flag) as soon as it changes ──
  const persist = useCallback(
    (questionId: number, payload: { selected_option_id?: number | null; marked_for_review?: boolean }) => {
      if (!resultIdRef.current) return;

      pendingRef.current += 1;
      setPendingSaves(pendingRef.current);

      saveChain.current = saveChain.current
        .catch(() => undefined)
        .then(() => saveAnswer(Number(examId), { question_id: questionId, ...payload }))
        .then(() => {
          setSaveError('');
          setSavedCount((n) => n + 1);
        })
        .catch((err: unknown) => {
          setSaveError(apiMessage(err, 'An answer could not be saved. Check the connection.'));
        })
        .finally(() => {
          pendingRef.current -= 1;
          setPendingSaves(pendingRef.current);
        });
    },
    [examId]
  );

  // ── Submit ────────────────────────────────────────────────
  const handleSubmit = useCallback(async () => {
    if (!resultId || submitting) return;
    setConfirmOpen(false);
    setSubmitting(true);
    try {
      const formattedAnswers = questions.map((q) => ({
        question_id: q.id,
        selected_option_id: answers[q.id] ?? null,
      }));
      const res = await submitExam(Number(examId), { result_id: resultId, answers: formattedAnswers });
      setFinalScore(res.data.score);
      setSubmitted(true);

      setLoadingResult(true);
      try {
        const detail = await getMyResultById(resultId);
        setResultDetail(detail.data.result);
        setResultResponses(detail.data.responses ?? []);
      } catch {
        /* fall back to the score returned by submit */
      } finally {
        setLoadingResult(false);
      }
    } catch (err: unknown) {
      setError(apiMessage(err, 'Failed to submit the examination. Try again.'));
      setSubmitting(false);
    }
  }, [resultId, submitting, questions, answers, examId]);

  // ── Load examination (start or resume) ────────────────────
  useEffect(() => {
    const init = async () => {
      try {
        const res = await startExam(Number(examId));
        if (!res.data.exam) {
          setError('Examination data not found. Return to the dashboard and try again.');
          return;
        }
        const loadedQuestions: Question[] = res.data.questions ?? [];
        setExam(res.data.exam);
        setQuestions(loadedQuestions);
        setResultId(res.data.result_id);
        resultIdRef.current = res.data.result_id;
        setTimeLeft(res.data.exam.duration_mins * 60);
        setTimerStarted(true);

        // Restore everything saved on this attempt: answers, review flags and
        // the navigator position that goes with them.
        const savedAnswers: SavedAnswer[] = res.data.answers ?? [];
        if (savedAnswers.length > 0) {
          const restoredAnswers: Record<number, number> = {};
          const restoredMarked: number[] = [];
          for (const saved of savedAnswers) {
            if (saved.selected_option_id !== null && saved.selected_option_id !== undefined) {
              restoredAnswers[saved.question_id] = saved.selected_option_id;
            }
            if (saved.marked_for_review) restoredMarked.push(saved.question_id);
          }
          setAnswers(restoredAnswers);
          setMarked(restoredMarked);

          const firstUnanswered = loadedQuestions.findIndex((q) => restoredAnswers[q.id] === undefined);
          setCurrent(firstUnanswered === -1 ? 0 : firstUnanswered);
          setResumed(true);
        }
      } catch (err: unknown) {
        setError(apiMessage(err, 'Failed to load the examination.'));
      } finally {
        setLoading(false);
      }
    };
    init();
  }, [examId]);

  // ── Countdown ─────────────────────────────────────────────
  useEffect(() => {
    if (!timerStarted || submitted || loading) return;
    const id = setInterval(() => {
      setTimeLeft((t) => (t > 0 ? t - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [timerStarted, submitted, loading]);

  // Auto-submit when the clock runs out.
  useEffect(() => {
    if (!timerStarted || submitted || loading || autoSubmittedRef.current) return;
    if (timeLeft === 0) {
      autoSubmittedRef.current = true;
      setTimeExpired(true);
      void handleSubmit();
    }
  }, [timeLeft, timerStarted, submitted, loading, handleSubmit]);

  const answeredCount = Object.keys(answers).length;
  const total = questions.length;
  const unansweredNumbers = questions
    .map((q, i) => (answers[q.id] === undefined ? i + 1 : 0))
    .filter((n) => n > 0);
  const markedNumbers = questions
    .map((q, i) => (marked.includes(q.id) ? i + 1 : 0))
    .filter((n) => n > 0);
  const totalMarks = questions.reduce((sum, q) => sum + Number(q.marks || 0), 0);
  const negative = Number(exam?.negative_marks || 0);

  const isMarked = (q: Question | undefined) => !!q && marked.includes(q.id);

  const goTo = (index: number) => setCurrent(Math.min(Math.max(index, 0), Math.max(total - 1, 0)));

  const selectOption = (question: Question, optionId: number) => {
    setAnswers((prev) => ({ ...prev, [question.id]: optionId }));
    persist(question.id, { selected_option_id: optionId });
  };

  const toggleMark = () => {
    const q = questions[current];
    if (!q) return;
    const nextMarked = !marked.includes(q.id);
    setMarked((prev) => (nextMarked ? [...prev, q.id] : prev.filter((id) => id !== q.id)));
    persist(q.id, { marked_for_review: nextMarked });
  };

  const clearResponse = () => {
    const q = questions[current];
    if (!q) return;
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[q.id];
      return next;
    });
    persist(q.id, { selected_option_id: null });
  };

  const saveAndNext = () => {
    if (current < total - 1) goTo(current + 1);
  };

  const timerClass = timeLeft <= 60 ? 'timer is-critical' : timeLeft <= 300 ? 'timer is-warn' : 'timer';
  // Share of the allotted time still left, for the rail under the header.
  const totalSeconds = Math.max(1, Number(exam?.duration_mins || 0) * 60);
  const elapsedPct = Math.min(100, Math.max(0, Math.round(((totalSeconds - timeLeft) / totalSeconds) * 100)));

  const saveStatus = pendingSaves > 0
    ? 'Saving…'
    : saveError
      ? 'Not saved'
      : savedCount > 0
        ? 'All answers saved'
        : 'Answers save as you select';

  // ── Post-submission ───────────────────────────────────────
  if (submitted) {
    if (resultDetail) {
      return (
        <AppShell active="results">
          <div className="container">
            <ExamResultDetailView
              result={resultDetail}
              responses={resultResponses}
              onAllResults={() => navigate('/student/results')}
              onDashboard={() => navigate('/student')}
            />
          </div>
        </AppShell>
      );
    }
    return (
      <AppShell active="results">
        <div className="container container-narrow" style={{ paddingTop: 24 }}>
          {timeExpired && (
            <div className="notice notice-warn">
              Time expired. The examination was submitted automatically with the answers recorded so far.
            </div>
          )}
          <div className="panel">
            <div className="panel-head">
              <span className="panel-title">Examination submitted</span>
            </div>
            <div className="panel-body">
              <p style={{ marginBottom: 12 }}>
                {exam?.title ?? 'Examination'} was submitted successfully.
              </p>
              <p className="mono" style={{ fontSize: 22, fontWeight: 700 }}>
                {finalScore} / {totalMarks} marks
              </p>
              {loadingResult && <p className="hint" style={{ marginTop: 8 }}>Loading the full answer sheet…</p>}
            </div>
            <div className="panel-foot">
              <button type="button" className="btn" onClick={() => navigate('/student/results')}>
                My results
              </button>
              <button type="button" className="btn btn-primary" onClick={() => navigate('/student')}>
                Back to examinations
              </button>
            </div>
          </div>
        </div>
      </AppShell>
    );
  }

  if (loading) {
    return (
      <div className="exam-shell">
        <div className="loading-state" style={{ marginTop: 60 }}>
          <div className="spinner" />
          Preparing the examination…
        </div>
      </div>
    );
  }

  if (error || !exam || total === 0) {
    return (
      <AppShell active="results">
        <div className="container container-narrow" style={{ paddingTop: 24 }}>
          <div className="notice notice-error">{error || 'This examination has no questions.'}</div>
          <button type="button" className="btn" onClick={() => navigate('/student')}>
            Back to examinations
          </button>
        </div>
      </AppShell>
    );
  }

  const q = questions[current];

  return (
    <div className="exam-shell">
      {/* Examination header — title, candidate, persistent timer */}
      <header className="exam-bar">
        <div className="exam-bar-left">
          <span className="exam-code">Paper&nbsp;{String(exam.id).padStart(3, '0')}</span>
          <div style={{ minWidth: 0 }}>
            <h1>{exam.title}</h1>
            <div className="candidate">
              Candidate: {user?.name ?? '—'} · Duration {fmtDuration(exam.duration_mins)}
            </div>
          </div>
        </div>
        <div className={timerClass} role="timer" aria-live="off">
          <div>
            <div className="timer-label">Time remaining</div>
            <div className="timer-value">{fmtClock(timeLeft)}</div>
          </div>
        </div>
      </header>

      <div className="time-track" aria-hidden="true">
        <span style={{ width: `${100 - elapsedPct}%` }} />
      </div>

      <div className="exam-strip">
        <span className="item">
          Question <strong>{current + 1}</strong> of <strong>{total}</strong>
        </span>
        <span className="item">
          Answered <strong>{answeredCount}</strong>
        </span>
        <span className="item">
          Not answered <strong>{total - answeredCount}</strong>
        </span>
        <span className="item">
          Marked for review <strong>{marked.length}</strong>
        </span>
        <span className="item spacer">
          Maximum marks <strong>{totalMarks}</strong>
        </span>
        <span className="item" aria-live="polite">
          <span
            className={pendingSaves > 0 ? 'badge badge-info' : saveError ? 'badge badge-bad' : 'badge badge-ok'}
          >
            {saveStatus}
          </span>
        </span>
      </div>

      <div className="exam-body">
        <div className="exam-main">
          {error && <div className="notice notice-error">{error}</div>}
          {saveError && <div className="notice notice-error">{saveError}</div>}
          {resumed && (
            <div className="notice notice-info">
              Resumed this attempt. {answeredCount} saved answer{answeredCount === 1 ? '' : 's'} and{' '}
              {marked.length} review flag{marked.length === 1 ? '' : 's'} restored — you can continue where you stopped.
            </div>
          )}

          <section className="q-panel">
            <div className="q-panel-head">
              <span className="q-index">
                Question {current + 1} of {total}
              </span>
              <span className="q-marks">
                Marks: <strong>{q?.marks ?? 0}</strong>
                {negative > 0 && (
                  <>
                    {' '}· Negative: <strong>−{negative}</strong>
                  </>
                )}{' '}
                · Single correct answer
              </span>
            </div>

            <div className="q-panel-body">
              <p className="q-text">{q?.content}</p>

              <div className="options" role="radiogroup" aria-label={`Question ${current + 1} options`}>
                {q?.options?.map((opt, oi) => {
                  const selected = answers[q.id] === opt.id;
                  return (
                    <label key={opt.id} className={selected ? 'option option-selected' : 'option'}>
                      <input
                        type="radio"
                        name={`q-${q.id}`}
                        value={opt.id}
                        checked={selected}
                        onChange={() => selectOption(q, opt.id)}
                      />
                      <span className="option-key">{LETTERS[oi] ?? oi + 1}</span>
                      <span className="option-text">{opt.content}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="q-actions">
              <button
                type="button"
                className="btn"
                disabled={current === 0}
                onClick={() => goTo(current - 1)}
              >
                Previous
              </button>
              <button type="button" className="btn" onClick={clearResponse}>
                Clear response
              </button>
              <button type="button" className="btn" onClick={toggleMark}>
                {isMarked(q) ? 'Unmark review' : 'Mark for review'}
              </button>
              <span className="grow" />
              {current < total - 1 ? (
                <button type="button" className="btn btn-primary" onClick={saveAndNext}>
                  Save &amp; next
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => setConfirmOpen(true)}>
                  Review &amp; submit
                </button>
              )}
            </div>
          </section>
        </div>

        {/* Question navigator */}
        <aside className="exam-side">
          <div className="side-block">
            <div className="palette-title">Question navigator</div>
            <div className="palette">
              {questions.map((item, i) => {
                const isAnswered = answers[item.id] !== undefined;
                const isMarkedItem = marked.includes(item.id);
                const classes = [
                  'pal',
                  isAnswered ? 'pal-answered' : '',
                  isMarkedItem ? 'pal-marked' : '',
                  i === current ? 'pal-current' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={classes}
                    onClick={() => goTo(i)}
                    aria-current={i === current ? 'true' : undefined}
                    title={`Question ${i + 1} — ${isAnswered ? 'answered' : 'not answered'}${
                      isMarkedItem ? ', marked for review' : ''
                    }`}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>

            <div className="legend">
              <div className="legend-item">
                <span className="legend-swatch answered" /> Answered
                <span className="count">{answeredCount}</span>
              </div>
              <div className="legend-item">
                <span className="legend-swatch" /> Not answered
                <span className="count">{total - answeredCount}</span>
              </div>
              <div className="legend-item">
                <span className="legend-swatch marked" /> Marked for review
                <span className="count">{marked.length}</span>
              </div>
              <div className="legend-item">
                <span className="legend-swatch current" /> Current question
              </div>
            </div>
          </div>

          <div className="side-block">
            <div className="submit-card">
              <div className="submit-title">Finish the paper</div>
              <div className="submit-figure">
                <b>{answeredCount}</b>
                <span>of {total} answered</span>
              </div>
              <p className="hint">
                {total - answeredCount === 0
                  ? 'Every question has an answer recorded.'
                  : `${total - answeredCount} question${total - answeredCount === 1 ? '' : 's'} still unanswered.`}
              </p>
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={() => setConfirmOpen(true)}
                disabled={submitting}
              >
                {submitting ? 'Submitting…' : 'Submit examination'}
              </button>
            </div>
            <p className="hint" style={{ marginTop: 10 }}>
              Submitting ends the attempt. Answers cannot be changed afterwards.
            </p>
          </div>

          <div className="side-block">
            <div className="palette-title">Instructions</div>
            <p className="hint" style={{ lineHeight: 1.6 }}>
              Select one option per question. Every selection is saved immediately, so a refresh or a dropped
              connection does not lose your answers — reopening the paper brings them back.
              Use <strong>Mark for review</strong> to flag a question and return to it.
              {negative > 0 && (
                <>
                  {' '}Each wrong answer deducts <strong>{negative}</strong> mark{negative === 1 ? '' : 's'};
                  an unanswered question deducts nothing.
                </>
              )}
              {exam.shuffle_questions && <> Questions are served in a randomised order for each candidate.</>}
              {' '}The examination is submitted automatically when the timer reaches zero.
            </p>
          </div>
        </aside>
      </div>

      {/* Submit confirmation */}
      {confirmOpen && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="submit-title">
          <div className="modal">
            <div className="modal-head" id="submit-title">
              Submit examination?
            </div>
            <div className="modal-body">
              <p style={{ marginBottom: 14 }}>
                You are about to submit <strong>{exam.title}</strong>. Answers cannot be changed after submission.
              </p>

              <table className="summary-table">
                <tbody>
                  <tr>
                    <td>Questions in this paper</td>
                    <td>{total}</td>
                  </tr>
                  <tr>
                    <td>Answered</td>
                    <td>{answeredCount}</td>
                  </tr>
                  <tr>
                    <td>Not answered</td>
                    <td>{total - answeredCount}</td>
                  </tr>
                  <tr>
                    <td>Marked for review</td>
                    <td>{marked.length}</td>
                  </tr>
                  <tr>
                    <td>Maximum marks</td>
                    <td>{totalMarks}</td>
                  </tr>
                  {negative > 0 && (
                    <tr>
                      <td>Negative marking</td>
                      <td>−{negative} per wrong answer</td>
                    </tr>
                  )}
                  <tr>
                    <td>Time remaining</td>
                    <td>{fmtClock(timeLeft)}</td>
                  </tr>
                </tbody>
              </table>

              {unansweredNumbers.length > 0 ? (
                <div className="notice notice-warn" style={{ marginBottom: 0 }}>
                  {unansweredNumbers.length} question{unansweredNumbers.length > 1 ? 's are' : ' is'} unanswered:{' '}
                  {unansweredNumbers.join(', ')}.
                </div>
              ) : (
                <div className="notice notice-info" style={{ marginBottom: 0 }}>
                  All {total} questions have an answer recorded.
                </div>
              )}

              {markedNumbers.length > 0 && (
                <p className="hint" style={{ marginTop: 10 }}>
                  Marked for review: {markedNumbers.join(', ')}.
                </p>
              )}
            </div>
            <div className="modal-foot">
              <button type="button" className="btn" onClick={() => setConfirmOpen(false)}>
                Return to examination
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleSubmit()}
                disabled={submitting}
              >
                {submitting ? 'Submitting…' : 'Submit examination'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AttemptExam;
