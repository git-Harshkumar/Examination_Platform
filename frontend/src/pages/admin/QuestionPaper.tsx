import { useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  getExamPaper,
  updateQuestion,
  reorderQuestions,
  deleteQuestion,
  type QuestionEditPayload,
} from '../../api/exam.api';
import AppShell from '../../component/AppShell';
import { fmtDateTime, fmtDuration } from '../../lib/format';

const LETTERS = 'ABCDEFGHIJ';

interface EditableOption {
  /** null for an option that has not been saved yet. */
  id: number | null;
  content: string;
  is_correct: boolean;
}

interface EditableQuestion {
  id: number;
  content: string;
  marks: number;
  order_no: number;
  options: EditableOption[];
  response_count: number;
}

interface PaperExam {
  id: number;
  title: string;
  description?: string | null;
  duration_mins: number;
  starts_at: string;
  ends_at: string;
  is_published: boolean;
  negative_marks: number;
  shuffle_questions: boolean;
}

const apiMessage = (err: unknown, fallback: string) => {
  const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
  return message || fallback;
};

/**
 * Question paper editor: fetch the whole paper, edit a question in place,
 * reorder questions, and see the answer key the candidates are scored against.
 */
const QuestionPaper = () => {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();

  const [exam, setExam] = useState<PaperExam | null>(null);
  const [questions, setQuestions] = useState<EditableQuestion[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [notice, setNotice] = useState<string>('');
  const [savingId, setSavingId] = useState<number | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const [reordering, setReordering] = useState<boolean>(false);

  const load = useCallback(async () => {
    try {
      const res = await getExamPaper(examId!);
      setExam(res.data.exam);
      const counts = res.data.summary?.response_counts ?? {};
      setQuestions(
        (res.data.questions ?? []).map((q: {
          id: number;
          content: string;
          marks: number;
          order_no: number;
          options: { id: number; content: string; is_correct: boolean }[];
        }) => ({
          id: q.id,
          content: q.content,
          marks: Number(q.marks),
          order_no: q.order_no,
          response_count: Number(counts[q.id] ?? 0),
          options: (q.options ?? []).map((o) => ({ id: o.id, content: o.content, is_correct: !!o.is_correct })),
        }))
      );
    } catch (err: unknown) {
      setError(apiMessage(err, 'Failed to load this question paper.'));
    } finally {
      setLoading(false);
    }
  }, [examId]);

  useEffect(() => {
    load();
  }, [load]);

  const patchQuestion = (id: number, patch: Partial<EditableQuestion>) => {
    setQuestions((qs) => qs.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const setOptionText = (qid: number, index: number, content: string) => {
    setQuestions((qs) =>
      qs.map((q) =>
        q.id === qid
          ? { ...q, options: q.options.map((o, i) => (i === index ? { ...o, content } : o)) }
          : q
      )
    );
  };

  const setCorrectOption = (qid: number, index: number) => {
    setQuestions((qs) =>
      qs.map((q) =>
        q.id === qid
          ? { ...q, options: q.options.map((o, i) => ({ ...o, is_correct: i === index })) }
          : q
      )
    );
  };

  const addOption = (qid: number) => {
    setQuestions((qs) =>
      qs.map((q) => {
        if (q.id !== qid || q.options.length >= 10) return q;
        return { ...q, options: [...q.options, { id: null, content: '', is_correct: false }] };
      })
    );
  };

  const removeOption = (qid: number, index: number) => {
    setQuestions((qs) =>
      qs.map((q) => {
        if (q.id !== qid || q.options.length <= 2) return q;
        const options = q.options.filter((_, i) => i !== index);
        // Never leave the question without a correct option.
        if (!options.some((o) => o.is_correct)) options[0] = { ...options[0], is_correct: true };
        return { ...q, options };
      })
    );
  };

  const saveQuestion = async (question: EditableQuestion) => {
    setRowErrors((prev) => ({ ...prev, [question.id]: '' }));
    setNotice('');

    if (!question.content.trim()) {
      setRowErrors((prev) => ({ ...prev, [question.id]: 'Question text cannot be empty.' }));
      return;
    }
    if (question.options.some((o) => !o.content.trim())) {
      setRowErrors((prev) => ({ ...prev, [question.id]: 'Every option needs text.' }));
      return;
    }
    if (!question.options.some((o) => o.is_correct)) {
      setRowErrors((prev) => ({ ...prev, [question.id]: 'Mark exactly one option as correct.' }));
      return;
    }

    const payload: QuestionEditPayload = {
      content: question.content.trim(),
      marks: Number(question.marks),
      options: question.options.map((o) => ({
        ...(o.id === null ? {} : { id: o.id }),
        content: o.content.trim(),
        is_correct: o.is_correct,
      })),
    };

    setSavingId(question.id);
    try {
      const res = await updateQuestion(question.id, payload);
      const updated = res.data.question;
      patchQuestion(question.id, {
        content: updated.content,
        marks: Number(updated.marks),
        options: (updated.options ?? []).map((o: { id: number; content: string; is_correct: boolean }) => ({
          id: o.id,
          content: o.content,
          is_correct: !!o.is_correct,
        })),
      });
      setNotice(`Question ${question.order_no} saved.`);
      // Scores and totals may have moved, so reload the paper metadata.
      await load();
    } catch (err: unknown) {
      setRowErrors((prev) => ({ ...prev, [question.id]: apiMessage(err, 'Failed to save this question.') }));
    } finally {
      setSavingId(null);
    }
  };

  const move = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= questions.length || reordering) return;

    const next = [...questions];
    [next[index], next[target]] = [next[target], next[index]];

    setReordering(true);
    setError('');
    setQuestions(next.map((q, i) => ({ ...q, order_no: i + 1 })));
    try {
      await reorderQuestions(examId!, next.map((q) => q.id));
      setNotice('Question order saved.');
    } catch (err: unknown) {
      setError(apiMessage(err, 'Failed to save the new question order.'));
      await load();
    } finally {
      setReordering(false);
    }
  };

  const removeQuestion = async (question: EditableQuestion) => {
    if (
      !window.confirm(
        question.response_count > 0
          ? `Delete question ${question.order_no}? It has ${question.response_count} candidate answer(s), and they will be deleted with it.`
          : `Delete question ${question.order_no}?`
      )
    ) {
      return;
    }
    try {
      await deleteQuestion(question.id);
      setNotice(`Question ${question.order_no} deleted.`);
      await load();
    } catch (err: unknown) {
      setError(apiMessage(err, 'Failed to delete this question.'));
    }
  };

  const totalMarks = questions.reduce((sum, q) => sum + Number(q.marks || 0), 0);

  return (
    <AppShell active="exams">
      <div className="container container-narrow">
        <div className="crumbs">
          <button type="button" onClick={() => navigate('/admin')}>
            Examinations
          </button>
          <span>/</span>
          <span>Question paper</span>
        </div>

        <div className="page-head">
          <div>
            <h1 className="page-title">{exam ? exam.title : 'Question paper'}</h1>
            <p className="page-sub">
              {exam
                ? `${fmtDuration(exam.duration_mins)} · opens ${fmtDateTime(exam.starts_at)} · closes ${fmtDateTime(
                    exam.ends_at
                  )}`
                : 'Loading…'}
            </p>
          </div>
          <div className="page-actions">
            <button type="button" className="btn" onClick={() => navigate(`/admin/exams/${examId}/results`)}>
              Results
            </button>
            <button type="button" className="btn" onClick={() => navigate('/admin')}>
              Back to register
            </button>
          </div>
        </div>

        <div className="kpis">
          <div className="kpi">
            <div className="kpi-label">Questions</div>
            <div className="kpi-value">{questions.length}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Total marks</div>
            <div className="kpi-value">{totalMarks}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Negative marking</div>
            <div className="kpi-value">
              {Number(exam?.negative_marks || 0) > 0 ? `−${exam?.negative_marks}` : 'None'}
            </div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Question order</div>
            <div className="kpi-value" style={{ fontSize: 15 }}>
              {exam?.shuffle_questions ? 'Shuffled' : 'Fixed'}
            </div>
          </div>
        </div>

        {error && <div className="notice notice-error">{error}</div>}
        {notice && <div className="notice notice-info">{notice}</div>}

        {loading && (
          <div className="loading-state">
            <div className="spinner" />
            Loading the question paper…
          </div>
        )}

        {!loading && questions.length === 0 && (
          <div className="empty-state">
            <h3>No questions yet</h3>
            <p>Add questions from the create-examination screen, then edit them here.</p>
          </div>
        )}

        {questions.map((question, index) => {
          const frozen = question.response_count > 0;
          return (
            <div className="panel" key={question.id}>
              <div className="panel-head">
                <span className="panel-title">
                  Question {index + 1} of {questions.length}
                  <span className="panel-note" style={{ marginLeft: 10, fontWeight: 400 }}>
                    position {question.order_no} · {question.response_count} answer
                    {question.response_count === 1 ? '' : 's'} recorded
                  </span>
                </span>
                <div className="actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => move(index, -1)}
                    disabled={index === 0 || reordering}
                    title="Move this question up"
                  >
                    ↑ Up
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => move(index, 1)}
                    disabled={index === questions.length - 1 || reordering}
                    title="Move this question down"
                  >
                    ↓ Down
                  </button>
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => removeQuestion(question)}>
                    Delete
                  </button>
                </div>
              </div>

              <div className="panel-body">
                {rowErrors[question.id] && <div className="notice notice-error">{rowErrors[question.id]}</div>}
                {frozen && (
                  <div className="notice notice-warn">
                    This question already has {question.response_count} candidate answer
                    {question.response_count === 1 ? '' : 's'}. You can edit the text, the marks and which option is
                    correct, but options cannot be added or removed.
                  </div>
                )}

                <div className="field">
                  <label className="label" htmlFor={`q-${question.id}-text`}>
                    Question text
                  </label>
                  <textarea
                    id={`q-${question.id}-text`}
                    className="textarea"
                    value={question.content}
                    onChange={(e) => patchQuestion(question.id, { content: e.target.value })}
                  />
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label className="label" htmlFor={`q-${question.id}-marks`}>
                      Marks
                    </label>
                    <input
                      id={`q-${question.id}-marks`}
                      className="input"
                      type="number"
                      min={1}
                      max={1000}
                      value={question.marks}
                      onChange={(e) => patchQuestion(question.id, { marks: Number(e.target.value) })}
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
                  {question.options.map((option, oi) => (
                    <div key={option.id ?? `new-${oi}`} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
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
                          name={`correct-${question.id}`}
                          checked={option.is_correct}
                          onChange={() => setCorrectOption(question.id, oi)}
                        />
                        Correct
                      </label>
                      <span className="option-key">{LETTERS[oi] ?? oi + 1}</span>
                      <input
                        className="input"
                        value={option.content}
                        onChange={(e) => setOptionText(question.id, oi, e.target.value)}
                        placeholder={`Option ${LETTERS[oi] ?? oi + 1}`}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => removeOption(question.id, oi)}
                        disabled={frozen || question.options.length <= 2}
                        title={frozen ? 'Options cannot be removed once candidates have answered' : 'Remove this option'}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => addOption(question.id)}
                    disabled={frozen || question.options.length >= 10}
                    title={frozen ? 'Options cannot be added once candidates have answered' : 'Add an option'}
                  >
                    Add option
                  </button>
                </div>
              </div>

              <div className="panel-foot">
                <span className="panel-note">
                  Changing marks or the correct option re-scores this paper's attempts.
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => saveQuestion(question)}
                  disabled={savingId === question.id}
                >
                  {savingId === question.id ? 'Saving…' : 'Save question'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </AppShell>
  );
};

export default QuestionPaper;
