import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { createExam, addQuestion } from '../../api/exam.api';
import AppShell from '../../component/AppShell';

type Option = { content: string; is_correct: boolean };

type Question = {
  content: string;
  type: 'mcq';
  marks: number;
  options: Option[];
};

type ExamForm = {
  title: string;
  description: string;
  duration_mins: number;
  starts_at: string;
  ends_at: string;
  /** Marks deducted for each wrong answer. 0 means no negative marking. */
  negative_marks: number;
  /** Serve the paper in a different order for each candidate. */
  shuffle_questions: boolean;
};

const LETTERS = 'ABCDEFGH';

const emptyQuestion = (): Question => ({
  content: '',
  type: 'mcq',
  marks: 1,
  options: [
    { content: '', is_correct: false },
    { content: '', is_correct: false },
    { content: '', is_correct: false },
    { content: '', is_correct: false },
  ],
});

const CreateExam = () => {
  const navigate = useNavigate();

  const [examForm, setExamForm] = useState<ExamForm>({
    title: '',
    description: '',
    duration_mins: 30,
    starts_at: '',
    ends_at: '',
    negative_marks: 0,
    shuffle_questions: false,
  });

  const [questions, setQuestions] = useState<Question[]>([emptyQuestion()]);
  const [step, setStep] = useState<number>(1);
  const [examId, setExamId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  // ── Step 1: save examination details ──────────────────────
  const handleCreateExam = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!examForm.title || !examForm.starts_at || !examForm.ends_at) {
      setError('Title, start date and end date are required');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createExam(examForm);
      setExamId(res.data.exam_id);
      setStep(2);
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(message || 'Failed to create examination');
    } finally {
      setSubmitting(false);
    }
  };

  const updateQuestion = (qi: number, field: 'content' | 'marks', value: string | number) => {
    setQuestions((qs) =>
      qs.map((q, i) => {
        if (i !== qi) return q;
        return field === 'content' ? { ...q, content: String(value) } : { ...q, marks: Number(value) };
      })
    );
  };

  const updateOption = (qi: number, oi: number, field: 'content' | 'is_correct', value: string | boolean) => {
    setQuestions((qs) =>
      qs.map((q, i) => {
        if (i !== qi) return q;
        const options: Option[] = q.options.map((o, j) => {
          if (field === 'is_correct') return { ...o, is_correct: j === oi };
          return j === oi ? { ...o, content: String(value) } : o;
        });
        return { ...q, options };
      })
    );
  };

  const addQuestionRow = () => setQuestions((qs) => [...qs, emptyQuestion()]);

  const removeQuestion = (qi: number) => {
    if (questions.length === 1) return;
    setQuestions((qs) => qs.filter((_, i) => i !== qi));
  };

  // ── Step 2: save questions ────────────────────────────────
  const handleSaveQuestions = async () => {
    setError('');

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.content.trim()) {
        setError(`Question ${i + 1} has no text.`);
        return;
      }
      if (q.type === 'mcq') {
        if (q.options.some((o) => !o.content.trim())) {
          setError(`Fill in all options for question ${i + 1}.`);
          return;
        }
        if (!q.options.some((o) => o.is_correct)) {
          setError(`Mark the correct option for question ${i + 1}.`);
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      for (let i = 0; i < questions.length; i++) {
        await addQuestion(examId!, { ...questions[i], order_no: i + 1 });
      }
      navigate('/admin');
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(message || 'Failed to save questions');
    } finally {
      setSubmitting(false);
    }
  };

  const totalMarks = questions.reduce((sum, q) => sum + Number(q.marks || 0), 0);

  return (
    <AppShell active="new-exam">
      <div className="container container-narrow">
        <div className="crumbs">
          <button type="button" onClick={() => navigate('/admin')}>
            Examinations
          </button>
          <span>/</span>
          <span>{step === 1 ? 'New examination' : 'Questions'}</span>
        </div>

        <div className="page-head">
          <div>
            <h1 className="page-title">{step === 1 ? 'Create examination' : 'Add questions'}</h1>
            <p className="page-sub">
              {step === 1
                ? 'Step 1 of 2 — examination details. The paper is created as a draft and is not visible to candidates until published.'
                : 'Step 2 of 2 — question paper. Each question carries one correct option.'}
            </p>
          </div>
        </div>

        <div className="kpis">
          <div className="kpi">
            <div className="kpi-label">Step</div>
            <div className="kpi-value">{step} / 2</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Duration</div>
            <div className="kpi-value">{examForm.duration_mins || '—'} min</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Questions</div>
            <div className="kpi-value">{step === 2 ? questions.length : '—'}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Total marks</div>
            <div className="kpi-value">{step === 2 ? totalMarks : '—'}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Negative marking</div>
            <div className="kpi-value">
              {Number(examForm.negative_marks) > 0 ? `−${examForm.negative_marks}` : 'None'}
            </div>
            <div className="kpi-note">{examForm.shuffle_questions ? 'Questions shuffled' : 'Fixed question order'}</div>
          </div>
        </div>

        {error && <div className="notice notice-error">{error}</div>}

        {step === 1 && (
          <form onSubmit={handleCreateExam}>
            <div className="panel">
              <div className="panel-head">
                <span className="panel-title">Examination details</span>
                <span className="panel-note">All fields marked * are required</span>
              </div>
              <div className="panel-body">
                <div className="field">
                  <label className="label" htmlFor="exam-title">
                    Title <span className="req">*</span>
                  </label>
                  <input
                    id="exam-title"
                    className="input"
                    value={examForm.title}
                    onChange={(e) => setExamForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="e.g. Database Management Systems — Mid-term"
                    required
                  />
                </div>

                <div className="field">
                  <label className="label" htmlFor="exam-description">
                    Description
                  </label>
                  <textarea
                    id="exam-description"
                    className="textarea"
                    value={examForm.description}
                    onChange={(e) => setExamForm((f) => ({ ...f, description: e.target.value }))}
                    placeholder="Shown to candidates on the examination list"
                  />
                </div>

                <div className="grid-3">
                  <div className="field">
                    <label className="label" htmlFor="exam-duration">
                      Duration (minutes) <span className="req">*</span>
                    </label>
                    <input
                      id="exam-duration"
                      className="input"
                      type="number"
                      min={1}
                      value={examForm.duration_mins}
                      onChange={(e) => setExamForm((f) => ({ ...f, duration_mins: Number(e.target.value) }))}
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="exam-starts">
                      Opens at <span className="req">*</span>
                    </label>
                    <input
                      id="exam-starts"
                      className="input"
                      type="datetime-local"
                      value={examForm.starts_at}
                      onChange={(e) => setExamForm((f) => ({ ...f, starts_at: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="exam-ends">
                      Closes at <span className="req">*</span>
                    </label>
                    <input
                      id="exam-ends"
                      className="input"
                      type="datetime-local"
                      value={examForm.ends_at}
                      onChange={(e) => setExamForm((f) => ({ ...f, ends_at: e.target.value }))}
                      required
                    />
                  </div>
                </div>

                <div className="form-section">
                  <div className="form-section-title">Marking scheme</div>
                  <div className="grid-2">
                    <div className="field">
                      <label className="label" htmlFor="exam-negative">
                        Negative marking
                      </label>
                      <input
                        id="exam-negative"
                        className="input"
                        type="number"
                        min={0}
                        max={100}
                        value={examForm.negative_marks}
                        onChange={(e) =>
                          setExamForm((f) => ({ ...f, negative_marks: Math.max(0, Number(e.target.value)) }))
                        }
                      />
                      <span className="hint">
                        Marks deducted for each wrong answer. An unanswered question never loses marks. Leave 0 for
                        none.
                      </span>
                    </div>
                    <div className="field">
                      <span className="label">Question order</span>
                      <label
                        style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--ink-2)' }}
                      >
                        <input
                          type="checkbox"
                          checked={examForm.shuffle_questions}
                          onChange={(e) => setExamForm((f) => ({ ...f, shuffle_questions: e.target.checked }))}
                        />
                        Shuffle questions for each candidate
                      </label>
                      <span className="hint">
                        Every candidate sees the paper in a different order; the order stays the same when they
                        resume.
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="panel-foot">
                <button type="button" className="btn" onClick={() => navigate('/admin')}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Creating…' : 'Continue to questions'}
                </button>
              </div>
            </div>
          </form>
        )}

        {step === 2 && (
          <>
            {questions.map((q, qi) => (
              <div className="panel" key={qi}>
                <div className="panel-head">
                  <span className="panel-title">Question {qi + 1}</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => removeQuestion(qi)}
                    disabled={questions.length === 1}
                  >
                    Remove
                  </button>
                </div>
                <div className="panel-body">
                  <div className="field">
                    <label className="label" htmlFor={`q-${qi}-text`}>
                      Question text
                    </label>
                    <textarea
                      id={`q-${qi}-text`}
                      className="textarea"
                      value={q.content}
                      onChange={(e) => updateQuestion(qi, 'content', e.target.value)}
                      placeholder="Enter the question"
                    />
                  </div>

                  <div className="grid-2">
                    <div className="field">
                      <label className="label" htmlFor={`q-${qi}-marks`}>
                        Marks
                      </label>
                      <input
                        id={`q-${qi}-marks`}
                        className="input"
                        type="number"
                        min={1}
                        value={q.marks}
                        onChange={(e) => updateQuestion(qi, 'marks', Number(e.target.value))}
                      />
                    </div>
                    <div className="field">
                      <span className="label">Answer type</span>
                      <div className="hint" style={{ paddingTop: 8 }}>
                        Single correct option (MCQ)
                      </div>
                    </div>
                  </div>

                  <div className="form-section">
                    <div className="form-section-title">Options — select the correct answer</div>
                    {q.options.map((opt, oi) => (
                      <div
                        key={oi}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}
                      >
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 12,
                            color: 'var(--ink-3)',
                            width: 76,
                            flex: 'none',
                          }}
                        >
                          <input
                            type="radio"
                            name={`correct-${qi}`}
                            checked={opt.is_correct}
                            onChange={() => updateOption(qi, oi, 'is_correct', true)}
                          />
                          Correct
                        </label>
                        <span className="option-key">{LETTERS[oi] ?? oi + 1}</span>
                        <input
                          className="input"
                          value={opt.content}
                          onChange={(e) => updateOption(qi, oi, 'content', e.target.value)}
                          placeholder={`Option ${LETTERS[oi] ?? oi + 1}`}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}

            <div className="panel">
              <div className="panel-body" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <button type="button" className="btn" onClick={addQuestionRow}>
                  Add another question
                </button>
                <span className="panel-note">
                  {questions.length} question{questions.length > 1 ? 's' : ''} · {totalMarks} marks total
                </span>
              </div>
              <div className="panel-foot">
                <button type="button" className="btn" onClick={() => setStep(1)}>
                  Back to details
                </button>
                <button type="button" className="btn btn-primary" onClick={handleSaveQuestions} disabled={submitting}>
                  {submitting ? 'Saving…' : 'Save questions'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
};

export default CreateExam;
