const db = require('../config/db');
const { toInt, toBool, cleanText, toTimestamp, has } = require('../utils/validate');

// ---------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------

/**
 * Re-derives score and total_marks for every attempt at an exam.
 * Needed after an admin changes a question's marks or which option is correct:
 * stored scores are otherwise only refreshed when a response row changes.
 * The formula matches trg_fn_sync_result_score exactly.
 */
const recalcExamResults = async (client, examId) => {
  await client.query(
    `UPDATE results r
        SET total_marks = (
              SELECT COALESCE(SUM(q.marks), 0)
                FROM questions q
               WHERE q.exam_id = r.exam_id
            ),
            score = (
              SELECT COALESCE(SUM(CASE WHEN resp.is_correct THEN q.marks ELSE 0 END), 0)
                     - COALESCE(e.negative_marks, 0) * COUNT(*) FILTER (
                         WHERE resp.selected_option_id IS NOT NULL AND resp.is_correct = FALSE
                       )
                FROM responses resp
                JOIN questions q ON q.id = resp.question_id
               WHERE resp.result_id = r.id
            )
       FROM exams e
      WHERE e.id = r.exam_id
        AND r.exam_id = $1`,
    [examId]
  );
};

const validateOptions = (raw) => {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 10) {
    return { error: 'options must be an array of 2 to 10 entries' };
  }

  const options = [];
  for (const item of raw) {
    const content = cleanText(item && item.content, 500);
    if (!content) return { error: 'every option needs non-empty content' };

    const correct = toBool(item.is_correct, false);
    if (!correct.ok) return { error: 'is_correct must be true or false' };

    let id = null;
    if (item.id !== undefined && item.id !== null) {
      id = toInt(item.id, { min: 1 });
      if (!id) return { error: 'option id must be a positive integer' };
    }

    options.push({ id, content, is_correct: correct.value });
  }

  const correctCount = options.filter((o) => o.is_correct).length;
  if (correctCount !== 1) {
    return { error: 'exactly one option must be marked correct' };
  }

  return { options };
};

// ---------------------------------------------------------------
// POST /api/admin/exams
// ---------------------------------------------------------------
const createExam = async (req, res) => {
  const body = req.body || {};

  const title = cleanText(body.title, 255);
  const description = cleanText(body.description, 2000);
  const duration = toInt(body.duration_mins, { min: 1, max: 1440 });
  const startsAt = toTimestamp(body.starts_at);
  const endsAt = toTimestamp(body.ends_at);
  const negative = toInt(body.negative_marks === undefined ? 0 : body.negative_marks, { min: 0, max: 100 });
  const shuffle = toBool(body.shuffle_questions, false);

  if (!title || duration === null || !startsAt || !endsAt) {
    return res.status(400).json({ message: 'title, duration_mins, starts_at and ends_at are required' });
  }
  if (new Date(endsAt) <= new Date(startsAt)) {
    return res.status(400).json({ message: 'ends_at must be after starts_at' });
  }
  if (negative === null) {
    return res.status(400).json({ message: 'negative_marks must be an integer between 0 and 100' });
  }
  if (!shuffle.ok) {
    return res.status(400).json({ message: 'shuffle_questions must be true or false' });
  }

  try {
    const result = await db.query(
      `INSERT INTO exams (title, description, duration_mins, starts_at, ends_at,
                          negative_marks, shuffle_questions, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [title, description, duration, startsAt, endsAt, negative, shuffle.value, req.user.id]
    );
    return res.status(201).json({ message: 'Exam created successfully', exam_id: result.rows[0].id });
  } catch (err) {
    console.error('createExam error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ---------------------------------------------------------------
// GET /api/admin/exams
// ---------------------------------------------------------------
const getAllExams = async (req, res) => {
  try {
    const result = await db.query(
      `SELECT e.id, e.title, e.description, e.duration_mins,
              e.starts_at, e.ends_at, e.is_published,
              e.negative_marks, e.shuffle_questions,
              COUNT(DISTINCT q.id)::int AS total_questions,
              COUNT(DISTINCT r.id)::int AS total_attempts
       FROM exams e
       LEFT JOIN questions q ON q.exam_id = e.id
       LEFT JOIN results   r ON r.exam_id = e.id
       WHERE e.created_by = $1
       GROUP BY e.id
       ORDER BY e.created_at DESC`,
      [req.user.id]
    );
    return res.status(200).json({ exams: result.rows });
  } catch (err) {
    console.error('getAllExams error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ---------------------------------------------------------------
// GET /api/admin/exams/:examId
// ---------------------------------------------------------------
const getExamById = async (req, res) => {
  const examId = toInt(req.params.examId, { min: 1 });
  if (!examId) return res.status(400).json({ message: 'Invalid examination id' });

  try {
    const examResult = await db.query(
      'SELECT * FROM exams WHERE id = $1 AND created_by = $2',
      [examId, req.user.id]
    );
    if (examResult.rows.length === 0) return res.status(404).json({ message: 'Exam not found' });

    const questionsResult = await db.query(
      `SELECT q.id, q.content, q.type, q.marks, q.order_no,
              COALESCE(
                JSON_AGG(JSON_BUILD_OBJECT('id', o.id, 'content', o.content, 'is_correct', o.is_correct) ORDER BY o.id)
                  FILTER (WHERE o.id IS NOT NULL),
                '[]'::json
              ) AS options
       FROM questions q
       LEFT JOIN options o ON o.question_id = q.id
       WHERE q.exam_id = $1
       GROUP BY q.id ORDER BY q.order_no, q.id`,
      [examId]
    );
    return res.status(200).json({ exam: { ...examResult.rows[0], questions: questionsResult.rows } });
  } catch (err) {
    console.error('getExamById error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ---------------------------------------------------------------
// GET /api/admin/exams/:examId/paper
// The whole paper, for the edit screen: exam settings plus every question
// with its options and answer key, in the order candidates will see.
// ---------------------------------------------------------------
const getExamPaper = async (req, res) => {
  const examId = toInt(req.params.examId, { min: 1 });
  if (!examId) return res.status(400).json({ message: 'Invalid examination id' });

  try {
    const examResult = await db.query(
      'SELECT * FROM exams WHERE id = $1 AND created_by = $2',
      [examId, req.user.id]
    );
    if (examResult.rows.length === 0) return res.status(404).json({ message: 'Exam not found' });
    const exam = examResult.rows[0];

    const questions = await db.query(
      `SELECT q.id, q.content, q.type, q.marks, q.order_no,
              COALESCE(
                JSON_AGG(JSON_BUILD_OBJECT('id', o.id, 'content', o.content, 'is_correct', o.is_correct) ORDER BY o.id)
                  FILTER (WHERE o.id IS NOT NULL),
                '[]'::json
              ) AS options
       FROM questions q
       LEFT JOIN options o ON o.question_id = q.id
       WHERE q.exam_id = $1
       GROUP BY q.id
       ORDER BY q.order_no, q.id`,
      [examId]
    );

    // How many attempts have answers, so the UI can warn that an option can no
    // longer be added or removed without touching candidate answers.
    const answered = await db.query(
      `SELECT q.id AS question_id, COUNT(resp.id)::int AS response_count
         FROM questions q
         LEFT JOIN responses resp ON resp.question_id = q.id
        WHERE q.exam_id = $1
        GROUP BY q.id`,
      [examId]
    );
    const responseCounts = {};
    for (const row of answered.rows) responseCounts[row.question_id] = row.response_count;

    const totalMarks = questions.rows.reduce((sum, q) => sum + Number(q.marks || 0), 0);

    return res.status(200).json({
      exam,
      questions: questions.rows,
      summary: {
        total_questions: questions.rows.length,
        total_marks: totalMarks,
        negative_marks: exam.negative_marks ?? 0,
        shuffle_questions: exam.shuffle_questions ?? false,
        response_counts: responseCounts,
      },
    });
  } catch (err) {
    console.error('getExamPaper error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ---------------------------------------------------------------
// PATCH /api/admin/exams/:examId/publish
// ---------------------------------------------------------------
const togglePublish = async (req, res) => {
  const examId = toInt(req.params.examId, { min: 1 });
  if (!examId) return res.status(400).json({ message: 'Invalid examination id' });

  try {
    const examResult = await db.query(
      'SELECT id, is_published FROM exams WHERE id = $1 AND created_by = $2',
      [examId, req.user.id]
    );
    if (examResult.rows.length === 0) return res.status(404).json({ message: 'Exam not found' });
    const newStatus = !examResult.rows[0].is_published;
    await db.query('UPDATE exams SET is_published = $1 WHERE id = $2', [newStatus, examId]);
    return res.status(200).json({ message: newStatus ? 'Exam published' : 'Exam unpublished', is_published: newStatus });
  } catch (err) {
    console.error('togglePublish error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ---------------------------------------------------------------
// DELETE /api/admin/exams/:examId
// ---------------------------------------------------------------
const deleteExam = async (req, res) => {
  const examId = toInt(req.params.examId, { min: 1 });
  if (!examId) return res.status(400).json({ message: 'Invalid examination id' });

  try {
    const result = await db.query(
      'DELETE FROM exams WHERE id = $1 AND created_by = $2',
      [examId, req.user.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ message: 'Exam not found' });
    return res.status(200).json({ message: 'Exam deleted successfully' });
  } catch (err) {
    console.error('deleteExam error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ---------------------------------------------------------------
// POST /api/admin/exams/:examId/questions
// ---------------------------------------------------------------
const addQuestion = async (req, res) => {
  const examId = toInt(req.params.examId, { min: 1 });
  if (!examId) return res.status(400).json({ message: 'Invalid examination id' });

  const body = req.body || {};
  const content = cleanText(body.content, 5000);
  const type = cleanText(body.type, 20) || 'mcq';
  const marks = toInt(body.marks === undefined ? 1 : body.marks, { min: 1, max: 1000 });
  const orderNo = toInt(body.order_no === undefined ? 0 : body.order_no, { min: 0, max: 100000 });
  const rawOptions = body.options === undefined ? [] : body.options;

  if (!content) return res.status(400).json({ message: 'Question content is required' });
  if (type !== 'mcq') return res.status(400).json({ message: 'Only mcq questions are supported' });
  if (marks === null) return res.status(400).json({ message: 'marks must be an integer between 1 and 1000' });
  if (orderNo === null) return res.status(400).json({ message: 'order_no must be a non-negative integer' });

  if (!Array.isArray(rawOptions) || rawOptions.length < 2) {
    return res.status(400).json({ message: 'MCQ needs at least 2 options' });
  }
  if (rawOptions.length > 10) {
    return res.status(400).json({ message: 'A question can have at most 10 options' });
  }
  const options = [];
  for (const opt of rawOptions) {
    const optionContent = cleanText(opt && opt.content, 500);
    if (!optionContent) return res.status(400).json({ message: 'Every option needs content' });
    const correct = toBool(opt.is_correct, false);
    if (!correct.ok) return res.status(400).json({ message: 'is_correct must be true or false' });
    options.push({ content: optionContent, is_correct: correct.value });
  }
  if (!options.some((o) => o.is_correct)) {
    return res.status(400).json({ message: 'At least one option must be correct' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // Only the exam's owner may add questions to it.
    const owned = await client.query('SELECT id FROM exams WHERE id = $1 AND created_by = $2', [examId, req.user.id]);
    if (owned.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Exam not found' });
    }

    const qResult = await client.query(
      `INSERT INTO questions (exam_id, content, type, marks, order_no)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [examId, content, type, marks, orderNo]
    );
    const questionId = qResult.rows[0].id;
    for (const opt of options) {
      await client.query(
        'INSERT INTO options (question_id, content, is_correct) VALUES ($1, $2, $3)',
        [questionId, opt.content, opt.is_correct]
      );
    }
    await recalcExamResults(client, examId);
    await client.query('COMMIT');
    return res.status(201).json({ message: 'Question added successfully', question_id: questionId });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('addQuestion error:', err);
    return res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
};

// ---------------------------------------------------------------
// PATCH /api/admin/questions/:questionId
// Edit a question's text, marks, position and options.
//
// Options are matched by id. Once candidates have answered the question, the
// set of options is frozen: text and the correct flag can change, but adding or
// removing an option would rewrite someone's paper, so it is refused.
// ---------------------------------------------------------------
const updateQuestion = async (req, res) => {
  const questionId = toInt(req.params.questionId, { min: 1 });
  if (!questionId) return res.status(400).json({ message: 'Invalid question id' });

  const body = req.body || {};

  const contentProvided = has(body, 'content');
  const marksProvided = has(body, 'marks');
  const orderProvided = has(body, 'order_no');
  const optionsProvided = has(body, 'options');

  if (!contentProvided && !marksProvided && !orderProvided && !optionsProvided) {
    return res.status(400).json({ message: 'Nothing to update: send content, marks, order_no or options' });
  }

  const content = contentProvided ? cleanText(body.content, 5000) : null;
  if (contentProvided && !content) {
    return res.status(400).json({ message: 'Question content cannot be empty' });
  }
  const marks = marksProvided ? toInt(body.marks, { min: 1, max: 1000 }) : null;
  if (marksProvided && marks === null) {
    return res.status(400).json({ message: 'marks must be an integer between 1 and 1000' });
  }
  const orderNo = orderProvided ? toInt(body.order_no, { min: 0, max: 100000 }) : null;
  if (orderProvided && orderNo === null) {
    return res.status(400).json({ message: 'order_no must be a non-negative integer' });
  }

  let options = null;
  if (optionsProvided) {
    const checked = validateOptions(body.options);
    if (checked.error) return res.status(400).json({ message: checked.error });
    options = checked.options;
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const questionRow = await client.query(
      `SELECT q.id, q.exam_id
         FROM questions q
         JOIN exams e ON e.id = q.exam_id
        WHERE q.id = $1 AND e.created_by = $2`,
      [questionId, req.user.id]
    );
    if (questionRow.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Question not found' });
    }
    const examId = questionRow.rows[0].exam_id;

    if (contentProvided || marksProvided || orderProvided) {
      await client.query(
        `UPDATE questions
            SET content  = COALESCE($2, content),
                marks    = COALESCE($3, marks),
                order_no = COALESCE($4, order_no)
          WHERE id = $1`,
        [questionId, content, marks, orderNo]
      );
    }

    if (options) {
      const existing = await client.query(
        'SELECT id FROM options WHERE question_id = $1 ORDER BY id',
        [questionId]
      );
      const existingIds = existing.rows.map((r) => r.id);
      const used = await client.query(
        'SELECT COUNT(*)::int AS n FROM responses WHERE question_id = $1',
        [questionId]
      );
      const responseCount = used.rows[0].n;

      const payloadIds = options.map((o) => o.id).filter((id) => id !== null);

      if (responseCount > 0) {
        // Frozen set: same options, edited in place.
        const sameSet =
          payloadIds.length === options.length &&
          payloadIds.length === existingIds.length &&
          payloadIds.every((id) => existingIds.includes(id));
        if (!sameSet) {
          await client.query('ROLLBACK');
          return res.status(409).json({
            message:
              `This question already has ${responseCount} candidate answer(s), so its options cannot be added or removed. ` +
              'You can still edit their text and which one is correct.',
          });
        }
        for (const option of options) {
          await client.query(
            'UPDATE options SET content = $1, is_correct = $2 WHERE id = $3 AND question_id = $4',
            [option.content, option.is_correct, option.id, questionId]
          );
        }
        // Re-derive is_correct on the stored answers, then let the score
        // trigger refresh the affected results.
        await client.query(
          'UPDATE responses SET updated_at = updated_at WHERE question_id = $1',
          [questionId]
        );
      } else {
        // No answers yet: replace the option set outright.
        await client.query('DELETE FROM options WHERE question_id = $1', [questionId]);
        for (const option of options) {
          await client.query(
            'INSERT INTO options (question_id, content, is_correct) VALUES ($1, $2, $3)',
            [questionId, option.content, option.is_correct]
          );
        }
      }
    }

    await recalcExamResults(client, examId);

    const updated = await client.query(
      `SELECT q.id, q.content, q.type, q.marks, q.order_no,
              COALESCE(
                JSON_AGG(JSON_BUILD_OBJECT('id', o.id, 'content', o.content, 'is_correct', o.is_correct) ORDER BY o.id)
                  FILTER (WHERE o.id IS NOT NULL),
                '[]'::json
              ) AS options
         FROM questions q
         LEFT JOIN options o ON o.question_id = q.id
        WHERE q.id = $1
        GROUP BY q.id`,
      [questionId]
    );

    await client.query('COMMIT');
    return res.status(200).json({ message: 'Question updated', question: updated.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('updateQuestion error:', err);
    return res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
};

// ---------------------------------------------------------------
// PATCH /api/admin/exams/:examId/questions/reorder
// Body: { order: [questionId, ...] } — must be exactly this exam's questions.
// ---------------------------------------------------------------
const reorderQuestions = async (req, res) => {
  const examId = toInt(req.params.examId, { min: 1 });
  if (!examId) return res.status(400).json({ message: 'Invalid examination id' });

  const rawOrder = (req.body || {}).order;
  if (!Array.isArray(rawOrder) || rawOrder.length === 0) {
    return res.status(400).json({ message: 'order must be a non-empty array of question ids' });
  }

  const order = [];
  for (const value of rawOrder) {
    const id = toInt(value, { min: 1 });
    if (!id) return res.status(400).json({ message: 'order must contain positive integer question ids' });
    if (order.includes(id)) return res.status(400).json({ message: `Question ${id} appears twice in order` });
    order.push(id);
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const owned = await client.query('SELECT id FROM exams WHERE id = $1 AND created_by = $2', [examId, req.user.id]);
    if (owned.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Exam not found' });
    }

    const current = await client.query('SELECT id FROM questions WHERE exam_id = $1', [examId]);
    const currentIds = current.rows.map((r) => r.id).sort((a, b) => a - b);
    const given = [...order].sort((a, b) => a - b);
    if (currentIds.length !== given.length || currentIds.some((id, i) => id !== given[i])) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'order must list every question of this examination exactly once' });
    }

    await client.query(
      `UPDATE questions q
          SET order_no = o.pos
         FROM (SELECT * FROM unnest($1::int[]) WITH ORDINALITY AS t(qid, pos)) o
        WHERE q.id = o.qid AND q.exam_id = $2`,
      [order, examId]
    );

    await client.query('COMMIT');

    const updated = await db.query(
      'SELECT id, order_no FROM questions WHERE exam_id = $1 ORDER BY order_no, id',
      [examId]
    );
    return res.status(200).json({ message: 'Question order updated', questions: updated.rows });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('reorderQuestions error:', err);
    return res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
};

// ---------------------------------------------------------------
// DELETE /api/admin/questions/:questionId
// ---------------------------------------------------------------
const deleteQuestion = async (req, res) => {
  const questionId = toInt(req.params.questionId, { min: 1 });
  if (!questionId) return res.status(400).json({ message: 'Invalid question id' });

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(
      `SELECT q.id, q.exam_id
         FROM questions q
         JOIN exams e ON e.id = q.exam_id
        WHERE q.id = $1 AND e.created_by = $2`,
      [questionId, req.user.id]
    );
    if (found.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Question not found' });
    }
    const examId = found.rows[0].exam_id;

    await client.query('DELETE FROM questions WHERE id = $1', [questionId]);
    await recalcExamResults(client, examId);
    await client.query('COMMIT');

    return res.status(200).json({ message: 'Question deleted successfully' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('deleteQuestion error:', err);
    return res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
};

// ---------------------------------------------------------------
// GET /api/admin/exams/:examId/results
// ---------------------------------------------------------------
const getExamResults = async (req, res) => {
  const examId = toInt(req.params.examId, { min: 1 });
  if (!examId) return res.status(400).json({ message: 'Invalid examination id' });

  try {
    const owned = await db.query('SELECT id FROM exams WHERE id = $1 AND created_by = $2', [examId, req.user.id]);
    if (owned.rows.length === 0) return res.status(404).json({ message: 'Exam not found' });

    const result = await db.query(
      `SELECT r.id, r.score, r.total_marks, r.submitted_at,
              u.id AS student_id, u.name AS student_name, u.email AS student_email,
              ROUND((r.score::numeric / NULLIF(r.total_marks, 0)) * 100, 1) AS percentage
       FROM results r
       INNER JOIN users u ON u.id = r.student_id
       WHERE r.exam_id = $1
       ORDER BY r.score DESC`,
      [examId]
    );
    return res.status(200).json({ results: result.rows });
  } catch (err) {
    console.error('getExamResults error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ---------------------------------------------------------------
// GET /api/admin/exams/:examId/results/:resultId/answers
// The named candidate's answer sheet for one exam, question by question.
// ---------------------------------------------------------------
const getResultAnswers = async (req, res) => {
  const examId = toInt(req.params.examId, { min: 1 });
  const resultId = toInt(req.params.resultId, { min: 1 });
  if (!examId || !resultId) return res.status(400).json({ message: 'Invalid examination or result id' });

  try {
    const examRow = await db.query(
      'SELECT id, title, negative_marks FROM exams WHERE id = $1 AND created_by = $2',
      [examId, req.user.id]
    );
    if (examRow.rows.length === 0) return res.status(404).json({ message: 'Exam not found' });
    const exam = examRow.rows[0];

    const resultRow = await db.query(
      `SELECT r.id, r.score, r.total_marks, r.submitted_at, r.created_at,
              u.id AS student_id, u.name AS student_name, u.email AS student_email,
              ROUND((r.score::numeric / NULLIF(r.total_marks, 0)) * 100, 1) AS percentage
         FROM results r
         INNER JOIN users u ON u.id = r.student_id
        WHERE r.id = $1 AND r.exam_id = $2`,
      [resultId, examId]
    );
    if (resultRow.rows.length === 0) {
      return res.status(404).json({ message: 'Result not found for this examination' });
    }
    const result = resultRow.rows[0];

    const answers = await db.query(
      `SELECT q.id AS question_id, q.order_no, q.content AS question, q.marks,
              resp.id AS response_id,
              resp.selected_option_id,
              COALESCE(resp.is_correct, FALSE) AS is_correct,
              COALESCE(resp.marked_for_review, FALSE) AS marked_for_review,
              resp.updated_at AS answered_at,
              sel.content AS selected_answer,
              corr.id AS correct_option_id,
              corr.content AS correct_answer
         FROM questions q
         LEFT JOIN responses resp ON resp.question_id = q.id AND resp.result_id = $1
         LEFT JOIN options sel ON sel.id = resp.selected_option_id
         LEFT JOIN LATERAL (
              SELECT o.id, o.content
                FROM options o
               WHERE o.question_id = q.id AND o.is_correct = TRUE
               ORDER BY o.id
               LIMIT 1
         ) corr ON TRUE
        WHERE q.exam_id = $2
        ORDER BY q.order_no, q.id`,
      [resultId, examId]
    );

    const negative = Number(exam.negative_marks || 0);
    let correct = 0;
    let wrong = 0;
    let unanswered = 0;

    const rows = answers.rows.map((row) => {
      const answered = row.selected_option_id !== null;
      let awarded = 0;
      if (answered && row.is_correct) {
        awarded = Number(row.marks);
        correct += 1;
      } else if (answered) {
        awarded = -negative;
        wrong += 1;
      } else {
        unanswered += 1;
      }
      return { ...row, marks_awarded: awarded };
    });

    return res.status(200).json({
      exam: { id: exam.id, title: exam.title, negative_marks: negative },
      student: { id: result.student_id, name: result.student_name, email: result.student_email },
      result: {
        id: result.id,
        score: result.score,
        total_marks: result.total_marks,
        percentage: result.percentage,
        submitted_at: result.submitted_at,
        created_at: result.created_at,
      },
      summary: {
        questions: rows.length,
        answered: rows.length - unanswered,
        correct,
        wrong,
        unanswered,
        negative_marks: negative,
      },
      answers: rows,
    });
  } catch (err) {
    console.error('getResultAnswers error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  createExam,
  getAllExams,
  getExamById,
  getExamPaper,
  togglePublish,
  deleteExam,
  addQuestion,
  updateQuestion,
  reorderQuestions,
  deleteQuestion,
  getExamResults,
  getResultAnswers,
};
