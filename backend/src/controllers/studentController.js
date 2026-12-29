const db = require('../config/db');
const { toInt, toBool, has } = require('../utils/validate');

// ---------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------

// Timestamps are shown to candidates in the examination cell's own timezone,
// not the server's, so "opens at 09:00" means what the notice says.
const EXAM_TIMEZONE = process.env.EXAM_TIMEZONE || 'Asia/Kolkata';

const formatWhen = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'the scheduled time';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: EXAM_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return d.toISOString();
  }
};

// The exam fields a candidate is allowed to see. Never the answer key.
const publicExam = (row) => ({
  id: row.id,
  title: row.title,
  description: row.description ?? null,
  duration_mins: row.duration_mins,
  starts_at: row.starts_at,
  ends_at: row.ends_at,
  negative_marks: row.negative_marks ?? 0,
  shuffle_questions: row.shuffle_questions ?? false,
});

/**
 * Questions of an exam with their options, without is_correct.
 * With shuffle_questions the order is derived from md5(result_id, question id):
 * different candidates see different orders, and one candidate sees the same
 * order on every refresh because it depends on the attempt, not on chance.
 */
const fetchQuestions = async (runner, examId, resultId, shuffle) => {
  // Only bind the result id when the order actually depends on it, otherwise
  // the unused parameter would make the statement invalid.
  const order = shuffle
    ? 'md5($2::text || q.id::text)'
    : 'q.order_no ASC, q.id ASC';
  const params = shuffle ? [examId, resultId] : [examId];

  const { rows } = await runner.query(
    `SELECT q.id, q.content, q.type, q.marks, q.order_no,
            COALESCE(
              JSON_AGG(JSON_BUILD_OBJECT('id', o.id, 'content', o.content) ORDER BY o.id)
                FILTER (WHERE o.id IS NOT NULL),
              '[]'::json
            ) AS options
       FROM questions q
       LEFT JOIN options o ON o.question_id = q.id
      WHERE q.exam_id = $1
      GROUP BY q.id
      ORDER BY ${order}`,
    params
  );
  return rows;
};

/** Answers already saved for an attempt — what a resume restores. */
const fetchSavedAnswers = async (runner, resultId) => {
  const { rows } = await runner.query(
    `SELECT question_id, selected_option_id, marked_for_review, updated_at
       FROM responses
      WHERE result_id = $1
      ORDER BY question_id`,
    [resultId]
  );
  return rows;
};

// The exam's questions, keyed by id, with the option ids that belong to each.
const fetchQuestionIndex = async (runner, examId) => {
  const { rows } = await runner.query(
    `SELECT q.id AS question_id, o.id AS option_id
       FROM questions q
       LEFT JOIN options o ON o.question_id = q.id
      WHERE q.exam_id = $1`,
    [examId]
  );

  const index = new Map();
  for (const row of rows) {
    if (!index.has(row.question_id)) index.set(row.question_id, new Set());
    if (row.option_id !== null) index.get(row.question_id).add(row.option_id);
  }
  return index;
};

// ---------------------------------------------------------------
// GET /api/student/exams
// Every published examination, including ones that have closed, so a
// candidate still sees the paper they sat instead of it vanishing.
// ---------------------------------------------------------------
const getAvailableExams = async (req, res) => {
  try {
    const result = await db.query(
      `SELECT e.id, e.title, e.description, e.duration_mins,
              e.starts_at, e.ends_at,
              e.negative_marks, e.shuffle_questions,
              COUNT(DISTINCT q.id)::int AS total_questions,
              SUM(q.marks)::int         AS total_marks,
              r.id                      AS result_id,
              r.submitted_at            AS submitted_at,
              CASE
                WHEN e.ends_at   <= NOW() THEN 'closed'
                WHEN e.starts_at >  NOW() THEN 'upcoming'
                ELSE 'open'
              END                       AS window_status
       FROM exams e
       LEFT JOIN questions q ON q.exam_id = e.id
       LEFT JOIN results   r ON r.exam_id = e.id AND r.student_id = $1
       WHERE e.is_published = TRUE
       GROUP BY e.id, r.id, r.submitted_at
       ORDER BY e.starts_at ASC`,
      [req.user.id]
    );
    return res.status(200).json({ exams: result.rows });
  } catch (err) {
    console.error('getAvailableExams error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ---------------------------------------------------------------
// POST /api/student/exams/:examId/start
// Start or resume an attempt. A resume returns the answers already saved.
// ---------------------------------------------------------------
const startExam = async (req, res) => {
  const examId = toInt(req.params.examId, { min: 1 });
  if (!examId) return res.status(400).json({ message: 'Invalid examination id' });

  try {
    const examResult = await db.query(
      `SELECT id, title, description, duration_mins, starts_at, ends_at,
              negative_marks, shuffle_questions,
              (NOW() < starts_at) AS not_started,
              (NOW() > ends_at)   AS closed
         FROM exams
        WHERE id = $1 AND is_published = TRUE`,
      [examId]
    );
    if (examResult.rows.length === 0) {
      return res.status(404).json({ message: 'Exam not found or not available' });
    }
    const exam = examResult.rows[0];

    // The window opens at starts_at. Refuse an early start with the opening
    // time, the same way a closed window is refused below.
    if (exam.not_started) {
      return res.status(403).json({
        code: 'EXAM_NOT_STARTED',
        message: `This examination has not opened yet. It opens on ${formatWhen(exam.starts_at)}.`,
        starts_at: exam.starts_at,
      });
    }
    if (exam.closed) {
      return res.status(403).json({
        code: 'EXAM_CLOSED',
        message: `This examination closed on ${formatWhen(exam.ends_at)} and can no longer be started.`,
        ends_at: exam.ends_at,
      });
    }

    // Already attempted?
    const existing = await db.query(
      'SELECT id, submitted_at FROM results WHERE exam_id = $1 AND student_id = $2',
      [examId, req.user.id]
    );
    if (existing.rows.length > 0 && existing.rows[0].submitted_at) {
      return res.status(409).json({ message: 'You have already submitted this exam' });
    }

    if (existing.rows.length > 0) {
      // Resume: same questions, same order, plus everything saved so far.
      const resultId = existing.rows[0].id;
      const questions = await fetchQuestions(db, examId, resultId, exam.shuffle_questions);
      const answers = await fetchSavedAnswers(db, resultId);

      return res.status(200).json({
        message: 'Resuming exam',
        result_id: resultId,
        exam: publicExam(exam),
        questions,
        answers,
      });
    }

    // First start: create the attempt row.
    const marksResult = await db.query(
      'SELECT COALESCE(SUM(marks), 0)::int AS total FROM questions WHERE exam_id = $1',
      [examId]
    );

    const result = await db.query(
      `INSERT INTO results (exam_id, student_id, total_marks)
       VALUES ($1, $2, $3) RETURNING id`,
      [examId, req.user.id, marksResult.rows[0].total]
    );
    const resultId = result.rows[0].id;

    const questions = await fetchQuestions(db, examId, resultId, exam.shuffle_questions);

    return res.status(201).json({
      message: 'Exam started',
      result_id: resultId,
      exam: publicExam(exam),
      questions,
      answers: [],
    });
  } catch (err) {
    console.error('startExam error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ---------------------------------------------------------------
// PUT /api/student/exams/:examId/answers
// Save one answer (and/or the review flag) for the caller's own attempt.
// Body: { question_id, selected_option_id | null, marked_for_review? }
//
// The attempt is taken from the token, never from the body, so a candidate
// cannot write into another candidate's paper. Every field is validated
// against this exam's own questions and options.
// ---------------------------------------------------------------
const saveAnswer = async (req, res) => {
  const examId = toInt(req.params.examId, { min: 1 });
  if (!examId) return res.status(400).json({ message: 'Invalid examination id' });

  const body = req.body || {};
  const questionId = toInt(body.question_id, { min: 1 });
  if (!questionId) {
    return res.status(400).json({ message: 'question_id is required and must be a positive integer' });
  }

  const optionProvided = has(body, 'selected_option_id');
  let optionId = null;
  if (optionProvided && body.selected_option_id !== null) {
    optionId = toInt(body.selected_option_id, { min: 1 });
    if (!optionId) {
      return res.status(400).json({ message: 'selected_option_id must be a positive integer, or null to clear the answer' });
    }
  }

  const markedProvided = has(body, 'marked_for_review');
  const marked = toBool(body.marked_for_review, false);
  if (markedProvided && !marked.ok) {
    return res.status(400).json({ message: 'marked_for_review must be true or false' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // The caller's own attempt at this exam.
    const resultCheck = await client.query(
      `SELECT r.id, r.submitted_at
         FROM results r
        WHERE r.exam_id = $1 AND r.student_id = $2`,
      [examId, req.user.id]
    );
    if (resultCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'No attempt found for this examination. Start the examination first.' });
    }
    if (resultCheck.rows[0].submitted_at) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'This examination has already been submitted. Answers can no longer be changed.' });
    }
    const resultId = resultCheck.rows[0].id;

    // The question must belong to this exam ...
    const questionCheck = await client.query(
      'SELECT id FROM questions WHERE id = $1 AND exam_id = $2',
      [questionId, examId]
    );
    if (questionCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'That question does not belong to this examination.' });
    }

    // ... and the option to this question.
    if (optionId) {
      const optionCheck = await client.query(
        'SELECT id FROM options WHERE id = $1 AND question_id = $2',
        [optionId, questionId]
      );
      if (optionCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'That option does not belong to this question.' });
      }
    }

    // Upsert: one row per (attempt, question). A key that is not in the body
    // keeps its stored value, so a review flag alone never clears an answer.
    const saved = await client.query(
      `INSERT INTO responses (result_id, question_id, selected_option_id, marked_for_review, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (result_id, question_id) DO UPDATE
         SET selected_option_id = CASE WHEN $5::boolean THEN EXCLUDED.selected_option_id
                                       ELSE responses.selected_option_id END,
             marked_for_review  = CASE WHEN $6::boolean THEN EXCLUDED.marked_for_review
                                       ELSE responses.marked_for_review END,
             updated_at         = NOW()
       RETURNING question_id, selected_option_id, marked_for_review, updated_at`,
      [resultId, questionId, optionId, marked.value, optionProvided, markedProvided]
    );

    await client.query('COMMIT');

    return res.status(200).json({
      message: 'Answer saved',
      answer: saved.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');

    // Raised by trg_fn_block_late_submission when the window has closed.
    if (err.code === 'P0001') {
      return res.status(409).json({ message: err.message });
    }
    console.error('saveAnswer error:', err);
    return res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
};

// ---------------------------------------------------------------
// POST /api/student/exams/:examId/submit
// Submit the attempt and return the score.
// Body: { result_id, answers?: [{ question_id, selected_option_id }] }
// Any answers sent here are saved first; answers already saved are kept.
// ---------------------------------------------------------------
const submitExam = async (req, res) => {
  const examId = toInt(req.params.examId, { min: 1 });
  if (!examId) return res.status(400).json({ message: 'Invalid examination id' });

  const body = req.body || {};
  const resultId = toInt(body.result_id, { min: 1 });
  if (!resultId) {
    return res.status(400).json({ message: 'result_id is required' });
  }

  const rawAnswers = body.answers === undefined ? [] : body.answers;
  if (!Array.isArray(rawAnswers)) {
    return res.status(400).json({ message: 'answers must be an array' });
  }
  if (rawAnswers.length > 500) {
    return res.status(400).json({ message: 'answers must contain at most 500 entries' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const resultCheck = await client.query(
      'SELECT id, submitted_at FROM results WHERE id = $1 AND student_id = $2 AND exam_id = $3',
      [resultId, req.user.id, examId]
    );
    if (resultCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Result not found' });
    }
    if (resultCheck.rows[0].submitted_at) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'Exam already submitted' });
    }

    // Validate every answer against this exam before writing anything.
    const index = await fetchQuestionIndex(client, examId);
    const seen = new Set();
    const answers = [];

    for (const answer of rawAnswers) {
      const questionId = toInt(answer && answer.question_id, { min: 1 });
      if (!questionId) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'Each answer needs a valid question_id' });
      }
      if (!index.has(questionId)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: `Question ${questionId} does not belong to this examination.` });
      }

      let optionId = null;
      if (answer.selected_option_id !== null && answer.selected_option_id !== undefined) {
        optionId = toInt(answer.selected_option_id, { min: 1 });
        if (!optionId) {
          await client.query('ROLLBACK');
          return res.status(400).json({ message: `selected_option_id for question ${questionId} must be a positive integer or null` });
        }
        if (!index.get(questionId).has(optionId)) {
          await client.query('ROLLBACK');
          return res.status(400).json({ message: `Option ${optionId} does not belong to question ${questionId}.` });
        }
      }

      if (seen.has(questionId)) continue; // last answer for a question wins
      seen.add(questionId);
      answers.push({ questionId, optionId });
    }

    // Save them. is_correct and the score are maintained by the database
    // triggers, so there is one scoring rule, not two.
    for (const answer of answers) {
      await client.query(
        `INSERT INTO responses (result_id, question_id, selected_option_id, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (result_id, question_id) DO UPDATE
           SET selected_option_id = EXCLUDED.selected_option_id,
               updated_at = NOW()`,
        [resultId, answer.questionId, answer.optionId]
      );
    }

    await client.query(
      'UPDATE results SET submitted_at = NOW() WHERE id = $1',
      [resultId]
    );

    const scored = await client.query('SELECT score FROM results WHERE id = $1', [resultId]);

    await client.query('COMMIT');

    return res.status(200).json({
      message: 'Exam submitted successfully',
      score: scored.rows[0].score,
    });
  } catch (err) {
    await client.query('ROLLBACK');

    if (err.code === 'P0001') {
      return res.status(409).json({ message: err.message });
    }
    console.error('submitExam error:', err);
    return res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
};

// ---------------------------------------------------------------
// GET /api/student/exams/results
// ---------------------------------------------------------------
const getMyResults = async (req, res) => {
  try {
    const result = await db.query(
      `SELECT r.id, r.score, r.total_marks, r.submitted_at, r.created_at,
              e.title       AS exam_title,
              e.duration_mins,
              ROUND((r.score::numeric / NULLIF(r.total_marks, 0)) * 100, 1) AS percentage
       FROM results r
       INNER JOIN exams e ON e.id = r.exam_id
       WHERE r.student_id = $1
       ORDER BY r.created_at DESC`,
      [req.user.id]
    );
    return res.status(200).json({ results: result.rows });
  } catch (err) {
    console.error('getMyResults error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ---------------------------------------------------------------
// GET /api/student/exams/results/:resultId
// ---------------------------------------------------------------
const getMyResultById = async (req, res) => {
  const resultId = toInt(req.params.resultId, { min: 1 });
  if (!resultId) return res.status(400).json({ message: 'Invalid result id' });

  try {
    const resultRow = await db.query(
      `SELECT r.id, r.score, r.total_marks, r.submitted_at,
              e.title AS exam_title, e.duration_mins,
              ROUND((r.score::numeric / NULLIF(r.total_marks, 0)) * 100, 1) AS percentage
       FROM results r
       INNER JOIN exams e ON e.id = r.exam_id
       WHERE r.id = $1 AND r.student_id = $2`,
      [resultId, req.user.id]
    );
    if (resultRow.rows.length === 0) {
      return res.status(404).json({ message: 'Result not found' });
    }

    const responses = await db.query(
      `SELECT q.id AS question_id, q.content AS question, q.marks,
              resp.selected_option_id,
              resp.is_correct,
              sel_opt.content  AS selected_answer,
              corr_opt.id      AS correct_option_id,
              corr_opt.content AS correct_answer
       FROM questions q
       LEFT JOIN responses resp  ON resp.question_id = q.id AND resp.result_id = $1
       LEFT JOIN options sel_opt  ON sel_opt.id = resp.selected_option_id
       LEFT JOIN options corr_opt ON corr_opt.question_id = q.id AND corr_opt.is_correct = TRUE
       WHERE q.exam_id = (SELECT exam_id FROM results WHERE id = $1)
       ORDER BY q.order_no, q.id`,
      [resultId]
    );

    return res.status(200).json({
      result: resultRow.rows[0],
      responses: responses.rows,
    });
  } catch (err) {
    console.error('getMyResultById error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  getAvailableExams,
  startExam,
  saveAnswer,
  submitExam,
  getMyResults,
  getMyResultById,
};
