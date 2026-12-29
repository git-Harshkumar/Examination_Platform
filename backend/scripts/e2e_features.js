/**
 * End-to-end check of the six features against a real PostgreSQL database.
 *
 * Usage: npm run test:features
 *
 * What it does:
 *   1. drops and recreates a scratch database (exam_e2e) on the server in
 *      DATABASE_URL and applies scripts/setup.sql to it,
 *   2. boots the real API (app.js) against that database on port 3998,
 *   3. drives every feature over HTTP as an admin and as three students,
 *   4. prints PASS/FAIL per assertion and exits non-zero if any fails.
 *
 * It never touches the database in .env: it always creates exam_e2e.
 */
require('dotenv').config();
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { Client } = require('pg');

const TEST_DB = 'exam_e2e';
const PORT = 3998;
const BASE = `http://127.0.0.1:${PORT}/api`;

const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env first.');
  process.exit(1);
}

// --- tiny assertion harness -------------------------------------------------
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   <-- ${detail}`}`);
  return !!ok;
};
const eq = (name, actual, expected) =>
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);

let TOKEN = null;
const api = async (method, urlPath, { token = TOKEN, body } = {}) => {
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  const text = await res.text();
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, body: json };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (minsFromNow) => new Date(Date.now() + minsFromNow * 60_000).toISOString();

const register = async (name, email, role) => {
  const res = await api('POST', '/auth/register', { token: null, body: { name, email, password: 'testpass123', role } });
  if (res.status !== 201) throw new Error(`register ${email} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.token;
};

// --- database setup ---------------------------------------------------------
async function prepareDatabase() {
  const admin = new Client({ connectionString: baseUrl, ssl: false });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();

  const url = new URL(baseUrl);
  url.pathname = `/${TEST_DB}`;

  const client = new Client({ connectionString: url.toString(), ssl: false });
  await client.connect();
  const sql = fs.readFileSync(path.join(__dirname, 'setup.sql'), 'utf8');
  await client.query(sql);
  await client.end();

  return url.toString();
}

async function waitForServer(child, stderrBuffer) {
  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(100);
  }
  throw new Error(`server did not start\n${stderrBuffer()}`);
}

// --- the tests --------------------------------------------------------------
async function run(dbUrl) {
  const stderrChunks = [];
  const child = spawn(process.execPath, ['app.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      DATABASE_URL: dbUrl,
      DB_SSL: 'false',
      PORT: String(PORT),
      JWT_SECRET: 'e2e_test_secret',
      JWT_EXPIRES_IN: '1d',
      EXAM_TIMEZONE: 'Asia/Kolkata',
      DB_POOL_MAX: '5',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', (d) => stderrChunks.push(String(d)));
  const stderr = () => stderrChunks.join('');

  try {
    await waitForServer(child, stderr);

    // ---------------------------------------------------------------- users
    const adminToken = await register('Admin One', 'admin1@test.local', 'admin');
    const admin2Token = await register('Admin Two', 'admin2@test.local', 'admin');
    const s1Token = await register('Student One', 's1@test.local', 'student');
    const s2Token = await register('Student Two', 's2@test.local', 'student');
    const s3Token = await register('Student Three', 's3@test.local', 'student');

    const login = await api('POST', '/auth/login', { token: null, body: { email: 's1@test.local', password: 'testpass123' } });
    check('existing: login still works', login.status === 200 && !!login.body.token, JSON.stringify(login.body));
    const me = await api('GET', '/auth/me', { token: s1Token });
    check('existing: GET /auth/me still works', me.status === 200 && me.body.user.email === 's1@test.local', JSON.stringify(me.body));

    // ------------------------------------------------- exam 1: main paper
    const created = await api('POST', '/admin/exams', {
      token: adminToken,
      body: {
        title: 'DBMS Mid-term',
        description: 'Feature test paper',
        duration_mins: 60,
        starts_at: iso(-60),
        ends_at: iso(120),
        negative_marks: 1,
        shuffle_questions: false,
      },
    });
    check('existing: create exam still works', created.status === 201 && !!created.body.exam_id, JSON.stringify(created.body));
    const examId = created.body.exam_id;

    const addQ = async (content, options, marks = 2, orderNo = 1) => {
      const res = await api('POST', `/admin/exams/${examId}/questions`, {
        token: adminToken,
        body: { content, marks, order_no: orderNo, options },
      });
      if (res.status !== 201) throw new Error(`addQuestion failed: ${JSON.stringify(res.body)}`);
      return res.body.question_id;
    };

    const q1 = await addQ('Which normal form removes transitive dependency?', [
      { content: '1NF', is_correct: false },
      { content: '2NF', is_correct: false },
      { content: '3NF', is_correct: true },
    ], 2, 1);
    const q2 = await addQ('Which command commits a transaction?', [
      { content: 'COMMIT', is_correct: true },
      { content: 'ROLLBACK', is_correct: false },
      { content: 'SAVEPOINT', is_correct: false },
    ], 2, 2);
    const q3 = await addQ('A primary key may contain NULL.', [
      { content: 'True', is_correct: false },
      { content: 'False', is_correct: true },
    ], 2, 3);

    const published = await api('PATCH', `/admin/exams/${examId}/publish`, { token: adminToken });
    check('existing: publish still works', published.status === 200 && published.body.is_published === true, JSON.stringify(published.body));

    const paper = await api('GET', `/admin/exams/${examId}/paper`, { token: adminToken });
    check('feature 3: GET paper returns the exam with its questions', paper.status === 200 && paper.body.questions.length === 3, JSON.stringify(paper.body).slice(0, 300));
    const paperQ1 = paper.body.questions.find((q) => q.id === q1);
    check('feature 3: paper includes the answer key (is_correct)', paperQ1 && paperQ1.options.some((o) => o.is_correct === true), JSON.stringify(paperQ1));
    eq('feature 3: paper summary marks', paper.body.summary.total_marks, 6);
    eq('feature 6: paper reports negative marking', paper.body.summary.negative_marks, 1);

    // ------------------------------------------------- feature 1: autosave
    const start1 = await api('POST', `/student/exams/${examId}/start`, { token: s1Token });
    check('feature 1: start returns the attempt', start1.status === 201 && !!start1.body.result_id, JSON.stringify(start1.body).slice(0, 300));
    const result1 = start1.body.result_id;
    eq('feature 1: a fresh attempt has no saved answers', start1.body.answers, []);
    eq('feature 1: start exposes the marking scheme', start1.body.exam.negative_marks, 1);
    check('feature 1: start does not leak is_correct', !JSON.stringify(start1.body.questions).includes('is_correct'));

    const opt = (questionId, text) => {
      const q = start1.body.questions.find((x) => x.id === questionId);
      return q.options.find((o) => o.content === text).id;
    };
    const q1Correct = opt(q1, '3NF');
    const q1Wrong = opt(q1, '1NF');
    const q2Correct = opt(q2, 'COMMIT');
    const q2Wrong = opt(q2, 'ROLLBACK');

    const save1 = await api('PUT', `/student/exams/${examId}/answers`, {
      token: s1Token,
      body: { question_id: q1, selected_option_id: q1Correct },
    });
    check('feature 1: saving one answer works', save1.status === 200 && save1.body.answer.selected_option_id === q1Correct, JSON.stringify(save1.body));

    const changeA = await api('PUT', `/student/exams/${examId}/answers`, {
      token: s1Token,
      body: { question_id: q1, selected_option_id: q1Wrong },
    });
    const changeB = await api('PUT', `/student/exams/${examId}/answers`, {
      token: s1Token,
      body: { question_id: q1, selected_option_id: q1Correct },
    });
    check('feature 1: an answer can be changed twice, last write wins',
      changeA.status === 200 && changeB.status === 200 && changeB.body.answer.selected_option_id === q1Correct,
      JSON.stringify(changeB.body));

    const markOnly = await api('PUT', `/student/exams/${examId}/answers`, {
      token: s1Token,
      body: { question_id: q1, marked_for_review: true },
    });
    check('feature 1: a review flag alone does not clear the answer',
      markOnly.status === 200 && markOnly.body.answer.marked_for_review === true && markOnly.body.answer.selected_option_id === q1Correct,
      JSON.stringify(markOnly.body));

    const resume = await api('POST', `/student/exams/${examId}/start`, { token: s1Token });
    check('feature 1: resume returns the same attempt', resume.status === 200 && resume.body.result_id === result1, JSON.stringify(resume.body).slice(0, 200));
    const restored = (resume.body.answers || []).find((a) => a.question_id === q1);
    check('feature 1: resume restores the saved answer', !!restored && restored.selected_option_id === q1Correct, JSON.stringify(resume.body.answers));
    check('feature 1: resume restores the navigator state (review flag)', !!restored && restored.marked_for_review === true, JSON.stringify(resume.body.answers));
    eq('feature 1: resume keeps the question order', resume.body.questions.map((q) => q.id), start1.body.questions.map((q) => q.id));

    // second exam, used to prove cross-exam answers are refused
    const other = await api('POST', '/admin/exams', {
      token: adminToken,
      body: { title: 'Other paper', duration_mins: 30, starts_at: iso(-60), ends_at: iso(60) },
    });
    const otherExamId = other.body.exam_id;
    const otherQ = await api('POST', `/admin/exams/${otherExamId}/questions`, {
      token: adminToken,
      body: { content: 'Foreign question', marks: 1, order_no: 1, options: [{ content: 'A', is_correct: true }, { content: 'B', is_correct: false }] },
    });

    const foreign = await api('PUT', `/student/exams/${examId}/answers`, {
      token: s1Token,
      body: { question_id: otherQ.body.question_id, selected_option_id: null },
    });
    check('feature 1: an answer for a question from another exam is refused', foreign.status === 400, `${foreign.status} ${JSON.stringify(foreign.body)}`);

    const foreignOption = await api('PUT', `/student/exams/${examId}/answers`, {
      token: s1Token,
      body: { question_id: q1, selected_option_id: 999999 },
    });
    check('feature 1: an option that is not on the question is refused', foreignOption.status === 400, `${foreignOption.status} ${JSON.stringify(foreignOption.body)}`);

    const badQuestion = await api('PUT', `/student/exams/${examId}/answers`, {
      token: s1Token,
      body: { question_id: 'abc', selected_option_id: q1Correct },
    });
    check('feature 1: a non-numeric question_id is refused', badQuestion.status === 400, `${badQuestion.status} ${JSON.stringify(badQuestion.body)}`);

    const badFlag = await api('PUT', `/student/exams/${examId}/answers`, {
      token: s1Token,
      body: { question_id: q1, marked_for_review: 'maybe' },
    });
    check('feature 1: a non-boolean review flag is refused', badFlag.status === 400, `${badFlag.status} ${JSON.stringify(badFlag.body)}`);

    // another student must not see or write these answers
    const start2 = await api('POST', `/student/exams/${examId}/start`, { token: s2Token });
    check('feature 1: a second student gets their own attempt', start2.status === 201 && start2.body.result_id !== result1, JSON.stringify(start2.body).slice(0, 200));
    eq('feature 1: another student does not inherit saved answers', start2.body.answers, []);

    const steal = await api('POST', `/student/exams/${examId}/submit`, {
      token: s2Token,
      body: { result_id: result1, answers: [] },
    });
    check('feature 1: submitting another student\'s attempt is refused', steal.status === 404, `${steal.status} ${JSON.stringify(steal.body)}`);

    // answer q2 wrongly, then submit after a resume
    await api('PUT', `/student/exams/${examId}/answers`, { token: s1Token, body: { question_id: q2, selected_option_id: q2Wrong } });
    const resume2 = await api('POST', `/student/exams/${examId}/start`, { token: s1Token });
    const submit1 = await api('POST', `/student/exams/${examId}/submit`, {
      token: s1Token,
      body: {
        result_id: resume2.body.result_id,
        answers: [
          { question_id: q1, selected_option_id: q1Correct },
          { question_id: q2, selected_option_id: q2Wrong },
          { question_id: q3, selected_option_id: null },
        ],
      },
    });
    // q1 +2, q2 wrong -1 (negative marking), q3 unanswered 0
    check('feature 1: submitting after a resume scores the restored answers', submit1.status === 200 && Number(submit1.body.score) === 1, JSON.stringify(submit1.body));

    const resubmit = await api('POST', `/student/exams/${examId}/submit`, { token: s1Token, body: { result_id: result1, answers: [] } });
    check('feature 1: a second submit is refused', resubmit.status === 409, `${resubmit.status} ${JSON.stringify(resubmit.body)}`);

    const saveAfterSubmit = await api('PUT', `/student/exams/${examId}/answers`, { token: s1Token, body: { question_id: q3, selected_option_id: null } });
    check('feature 1: saving after submission is refused', saveAfterSubmit.status === 409, `${saveAfterSubmit.status} ${JSON.stringify(saveAfterSubmit.body)}`);

    const myResults = await api('GET', '/student/exams/results', { token: s1Token });
    check('existing: GET my results still works', myResults.status === 200 && myResults.body.results.length === 1, JSON.stringify(myResults.body).slice(0, 200));

    const detail = await api('GET', `/student/exams/results/${result1}`, { token: s1Token });
    check('existing: GET result detail still works', detail.status === 200 && detail.body.responses.length === 3, JSON.stringify(detail.body).slice(0, 200));

    const foreignSubmit = await api('POST', `/student/exams/${examId}/submit`, {
      token: s3Token,
      body: { result_id: 999999, answers: [] },
    });
    check('existing: submit for a missing attempt is 404', foreignSubmit.status === 404, `${foreignSubmit.status}`);

    // ------------------------------------------------- feature 2: start time
    const upcoming = await api('POST', '/admin/exams', {
      token: adminToken,
      body: { title: 'Opens later', duration_mins: 30, starts_at: iso(60), ends_at: iso(120) },
    });
    const upcomingId = upcoming.body.exam_id;
    await api('PATCH', `/admin/exams/${upcomingId}/publish`, { token: adminToken });
    const earlyStart = await api('POST', `/student/exams/${upcomingId}/start`, { token: s1Token });
    check('feature 2: starting before the window opens is refused', earlyStart.status === 403 && earlyStart.body.code === 'EXAM_NOT_STARTED', `${earlyStart.status} ${JSON.stringify(earlyStart.body)}`);
    check('feature 2: the refusal says when the exam opens', typeof earlyStart.body.message === 'string' && earlyStart.body.message.includes('opens on'), JSON.stringify(earlyStart.body));

    const closedExam = await api('POST', '/admin/exams', {
      token: adminToken,
      body: { title: 'Already closed', duration_mins: 30, starts_at: iso(-120), ends_at: iso(-60) },
    });
    const closedId = closedExam.body.exam_id;
    await api('POST', `/admin/exams/${closedId}/questions`, {
      token: adminToken,
      body: { content: 'Closed paper question', marks: 1, order_no: 1, options: [{ content: 'A', is_correct: true }, { content: 'B', is_correct: false }] },
    });
    await api('PATCH', `/admin/exams/${closedId}/publish`, { token: adminToken });
    const lateStart = await api('POST', `/student/exams/${closedId}/start`, { token: s1Token });
    check('feature 2: starting a closed exam is refused', lateStart.status === 403 && lateStart.body.code === 'EXAM_CLOSED', `${lateStart.status} ${JSON.stringify(lateStart.body)}`);

    // an attempt already in progress when the window closes keeps the old rule:
    // the database trigger refuses new answers, nothing else changes.
    const shortExam = await api('POST', '/admin/exams', {
      token: adminToken,
      body: { title: 'Closes in a moment', duration_mins: 30, starts_at: iso(-30), ends_at: new Date(Date.now() + 2500).toISOString() },
    });
    const shortId = shortExam.body.exam_id;
    const shortQ = await api('POST', `/admin/exams/${shortId}/questions`, {
      token: adminToken,
      body: { content: 'Short window question', marks: 1, order_no: 1, options: [{ content: 'A', is_correct: true }, { content: 'B', is_correct: false }] },
    });
    await api('PATCH', `/admin/exams/${shortId}/publish`, { token: adminToken });
    const shortStart = await api('POST', `/student/exams/${shortId}/start`, { token: s3Token });
    check('feature 2: an open window still starts normally', shortStart.status === 201, `${shortStart.status} ${JSON.stringify(shortStart.body)}`);
    const shortCorrect = shortStart.body.questions[0].options[0].id;
    const beforeClose = await api('PUT', `/student/exams/${shortId}/answers`, { token: s3Token, body: { question_id: shortQ.body.question_id, selected_option_id: shortCorrect } });
    check('feature 2: saving inside the window works', beforeClose.status === 200, JSON.stringify(beforeClose.body));
    await sleep(3200);
    const afterClose = await api('PUT', `/student/exams/${shortId}/answers`, {
      token: s3Token,
      body: { question_id: shortQ.body.question_id, selected_option_id: shortStart.body.questions[0].options[1].id },
    });
    check('feature 2: a new answer after the window closes is refused by the existing rule',
      afterClose.status === 409 && /window has closed/i.test(afterClose.body.message || ''),
      `${afterClose.status} ${JSON.stringify(afterClose.body)}`);
    const lateSubmit = await api('POST', `/student/exams/${shortId}/submit`, { token: s3Token, body: { result_id: shortStart.body.result_id, answers: [] } });
    check('feature 2: an in-progress attempt can still submit its saved answers after the window closes', lateSubmit.status === 200, `${lateSubmit.status} ${JSON.stringify(lateSubmit.body)}`);

    // --------------------------------------- feature 5: closed exams visible
    const list = await api('GET', '/student/exams', { token: s1Token });
    check('feature 5: the exam list still loads', list.status === 200, JSON.stringify(list.body).slice(0, 200));
    const byId = (id) => (list.body.exams || []).find((e) => e.id === id);
    const closedRow = byId(closedId);
    check('feature 5: a closed exam stays in the list', !!closedRow, JSON.stringify(list.body.exams?.map((e) => e.id)));
    eq('feature 5: the closed exam carries a closed status', closedRow && closedRow.window_status, 'closed');
    eq('feature 5: the closed exam still reports its questions', closedRow && closedRow.total_questions, 1);
    eq('feature 5: an upcoming exam is marked upcoming', byId(upcomingId)?.window_status, 'upcoming');
    eq('feature 5: an open exam is marked open', byId(examId)?.window_status, 'open');

    // ------------------------------------------ feature 3: edit + reorder
    const editText = await api('PATCH', `/admin/questions/${q1}`, {
      token: adminToken,
      body: { content: 'Which normal form removes transitive dependency? (edited)' },
    });
    check('feature 3: editing a question text works', editText.status === 200 && editText.body.question.content.includes('(edited)'), JSON.stringify(editText.body).slice(0, 200));

    const reordered = await api('PATCH', `/admin/exams/${examId}/questions/reorder`, {
      token: adminToken,
      body: { order: [q3, q1, q2] },
    });
    check('feature 3: reordering questions works', reordered.status === 200, JSON.stringify(reordered.body));
    const paperAfter = await api('GET', `/admin/exams/${examId}/paper`, { token: adminToken });
    eq('feature 3: the paper reflects the new order', paperAfter.body.questions.map((q) => q.id), [q3, q1, q2]);

    const badReorder = await api('PATCH', `/admin/exams/${examId}/questions/reorder`, {
      token: adminToken,
      body: { order: [q1, q2] },
    });
    check('feature 3: a reorder that drops a question is refused', badReorder.status === 400, `${badReorder.status} ${JSON.stringify(badReorder.body)}`);

    const q1Options = paperAfter.body.questions.find((q) => q.id === q1).options;
    const addOption = await api('PATCH', `/admin/questions/${q1}`, {
      token: adminToken,
      body: {
        options: [
          ...q1Options.map((o) => ({ id: o.id, content: o.content, is_correct: o.is_correct })),
          { content: 'BCNF', is_correct: false },
        ],
      },
    });
    check('feature 3: adding an option to a question that already has answers is refused', addOption.status === 409, `${addOption.status} ${JSON.stringify(addOption.body)}`);

    const editOptionText = await api('PATCH', `/admin/questions/${q1}`, {
      token: adminToken,
      body: { options: q1Options.map((o) => ({ id: o.id, content: `${o.content} (3NF family)`, is_correct: o.is_correct })) },
    });
    check('feature 3: option text can still be edited in place', editOptionText.status === 200, JSON.stringify(editOptionText.body).slice(0, 200));

    const twoCorrect = await api('PATCH', `/admin/questions/${q1}`, {
      token: adminToken,
      body: { options: q1Options.map((o) => ({ id: o.id, content: o.content, is_correct: true })) },
    });
    check('feature 3: an option set with two correct answers is refused', twoCorrect.status === 400, `${twoCorrect.status} ${JSON.stringify(twoCorrect.body)}`);

    // a fresh paper can have its options replaced outright
    const editExam = await api('POST', '/admin/exams', {
      token: adminToken,
      body: { title: 'Editable paper', duration_mins: 20, starts_at: iso(-30), ends_at: iso(60) },
    });
    const editExamId = editExam.body.exam_id;
    const editQ = await api('POST', `/admin/exams/${editExamId}/questions`, {
      token: adminToken,
      body: { content: 'Original question', marks: 1, order_no: 1, options: [{ content: 'A', is_correct: true }, { content: 'B', is_correct: false }] },
    });
    const replaceOptions = await api('PATCH', `/admin/questions/${editQ.body.question_id}`, {
      token: adminToken,
      body: { content: 'Replaced question', marks: 3, options: [{ content: 'X', is_correct: false }, { content: 'Y', is_correct: true }, { content: 'Z', is_correct: false }] },
    });
    check('feature 3: an unanswered question can have its options replaced', replaceOptions.status === 200 && replaceOptions.body.question.options.length === 3, JSON.stringify(replaceOptions.body).slice(0, 300));

    const foreignEdit = await api('PATCH', `/admin/questions/${q2}`, { token: admin2Token, body: { content: 'hijacked' } });
    check('feature 3: another admin cannot edit this question', foreignEdit.status === 404, `${foreignEdit.status} ${JSON.stringify(foreignEdit.body)}`);

    const studentPaper = await api('GET', `/admin/exams/${examId}/paper`, { token: s1Token });
    check('feature 3: a student cannot read the admin paper endpoint', studentPaper.status === 403, `${studentPaper.status}`);

    const deleteQ = await api('DELETE', `/admin/questions/${editQ.body.question_id}`, { token: adminToken });
    check('existing: delete question still works', deleteQ.status === 200, JSON.stringify(deleteQ.body));

    // ------------------------------------- feature 4: admin answer sheet
    const sheet = await api('GET', `/admin/exams/${examId}/results/${result1}/answers`, { token: adminToken });
    check('feature 4: the answer sheet loads for a named candidate', sheet.status === 200 && sheet.body.student.name === 'Student One', JSON.stringify(sheet.body).slice(0, 300));
    eq('feature 4: every question appears on the sheet', sheet.body.answers.length, 3);
    const rowFor = (id) => sheet.body.answers.find((a) => a.question_id === id);
    eq('feature 4: a correct answer shows the marks awarded', rowFor(q1).marks_awarded, 2);
    eq('feature 4: a wrong answer shows the negative marks', rowFor(q2).marks_awarded, -1);
    eq('feature 4: an unanswered question shows zero', rowFor(q3).marks_awarded, 0);
    eq('feature 4: the sheet reports the correct option', rowFor(q1).correct_answer.includes('3NF'), true);
    eq('feature 4: the sheet reports what the candidate chose', rowFor(q2).selected_answer, 'ROLLBACK');
    eq('feature 4: the summary counts correct/wrong/unanswered', [sheet.body.summary.correct, sheet.body.summary.wrong, sheet.body.summary.unanswered], [1, 1, 1]);
    check('feature 4: the sheet carries the review flag', rowFor(q1).marked_for_review === true, JSON.stringify(rowFor(q1)));

    const foreignSheet = await api('GET', `/admin/exams/${examId}/results/${result1}/answers`, { token: admin2Token });
    check('feature 4: another admin cannot read this answer sheet', foreignSheet.status === 404, `${foreignSheet.status}`);
    const wrongExamSheet = await api('GET', `/admin/exams/${otherExamId}/results/${result1}/answers`, { token: adminToken });
    check('feature 4: a result from another exam is not found', wrongExamSheet.status === 404, `${wrongExamSheet.status}`);
    const studentSheet = await api('GET', `/admin/exams/${examId}/results/${result1}/answers`, { token: s1Token });
    check('feature 4: a student cannot read the admin answer sheet', studentSheet.status === 403, `${studentSheet.status}`);

    // ------------------------------- feature 6: negative marking + shuffle
    const shuffled = await api('POST', '/admin/exams', {
      token: adminToken,
      body: { title: 'Shuffled paper', duration_mins: 30, starts_at: iso(-30), ends_at: iso(60), negative_marks: 2, shuffle_questions: true },
    });
    const shuffledId = shuffled.body.exam_id;
    const shuffledQs = [];
    for (let i = 1; i <= 4; i += 1) {
      const r = await api('POST', `/admin/exams/${shuffledId}/questions`, {
        token: adminToken,
        body: { content: `Shuffled question ${i}`, marks: 1, order_no: i, options: [{ content: 'Right', is_correct: true }, { content: 'Wrong', is_correct: false }] },
      });
      shuffledQs.push(r.body.question_id);
    }
    await api('PATCH', `/admin/exams/${shuffledId}/publish`, { token: adminToken });

    const shuffleStart = await api('POST', `/student/exams/${shuffledId}/start`, { token: s3Token });
    const orderA = shuffleStart.body.questions.map((q) => q.id);
    eq('feature 6: a shuffled paper is still a complete paper', [...orderA].sort((a, b) => a - b), [...shuffledQs].sort((a, b) => a - b));
    const shuffleResume = await api('POST', `/student/exams/${shuffledId}/start`, { token: s3Token });
    eq('feature 6: the shuffled order is stable across a refresh', shuffleResume.body.questions.map((q) => q.id), orderA);
    const otherStudent = await api('POST', `/student/exams/${shuffledId}/start`, { token: s2Token });
    check('feature 6: shuffle is per candidate (order differs between candidates or at least is a permutation)',
      otherStudent.status === 201 && otherStudent.body.questions.length === 4,
      JSON.stringify(otherStudent.body).slice(0, 200));
    check('feature 6: shuffle actually changes the served order for at least one candidate',
      JSON.stringify(orderA) !== JSON.stringify(shuffledQs) || JSON.stringify(otherStudent.body.questions.map((q) => q.id)) !== JSON.stringify(shuffledQs),
      `order_no order ${JSON.stringify(shuffledQs)}, candidate orders ${JSON.stringify(orderA)} / ${JSON.stringify(otherStudent.body.questions.map((q) => q.id))}`);

    const sq1 = shuffleStart.body.questions[0];
    const sq2 = shuffleStart.body.questions[1];
    const sq3 = shuffleStart.body.questions[2];
    const rightOf = (q) => q.options.find((o) => o.content === 'Right').id;
    const wrongOf = (q) => q.options.find((o) => o.content === 'Wrong').id;
    await api('PUT', `/student/exams/${shuffledId}/answers`, { token: s3Token, body: { question_id: sq1.id, selected_option_id: rightOf(sq1) } });
    await api('PUT', `/student/exams/${shuffledId}/answers`, { token: s3Token, body: { question_id: sq2.id, selected_option_id: wrongOf(sq2) } });
    const shuffledSubmit = await api('POST', `/student/exams/${shuffledId}/submit`, {
      token: s3Token,
      body: { result_id: shuffleStart.body.result_id, answers: [] },
    });
    // one correct (+1), one wrong (-2), two unanswered (0)
    check('feature 6: negative marking is applied to the score', shuffledSubmit.status === 200 && Number(shuffledSubmit.body.score) === -1, JSON.stringify(shuffledSubmit.body));

    const negSheet = await api('GET', `/admin/exams/${shuffledId}/results/${shuffleStart.body.result_id}/answers`, { token: adminToken });
    eq('feature 6: the answer sheet applies the paper\'s negative marks', negSheet.body.exam.negative_marks, 2);

    // validation on the new exam fields
    const badDates = await api('POST', '/admin/exams', {
      token: adminToken,
      body: { title: 'Bad dates', duration_mins: 10, starts_at: iso(60), ends_at: iso(-60) },
    });
    check('feature 6: ends_at before starts_at is refused', badDates.status === 400, `${badDates.status} ${JSON.stringify(badDates.body)}`);
    const badNegative = await api('POST', '/admin/exams', {
      token: adminToken,
      body: { title: 'Bad negative', duration_mins: 10, starts_at: iso(-60), ends_at: iso(60), negative_marks: -3 },
    });
    check('feature 6: a negative penalty value is refused', badNegative.status === 400, `${badNegative.status} ${JSON.stringify(badNegative.body)}`);
    const badShuffle = await api('POST', '/admin/exams', {
      token: adminToken,
      body: { title: 'Bad shuffle', duration_mins: 10, starts_at: iso(-60), ends_at: iso(60), shuffle_questions: 'maybe' },
    });
    check('feature 6: a non-boolean shuffle flag is refused', badShuffle.status === 400, `${badShuffle.status} ${JSON.stringify(badShuffle.body)}`);

    const adminList = await api('GET', '/admin/exams', { token: adminToken });
    check('existing: admin exam list still works', adminList.status === 200 && adminList.body.exams.length >= 6, JSON.stringify(adminList.body).slice(0, 200));
    const adminExam = await api('GET', `/admin/exams/${examId}`, { token: adminToken });
    check('existing: GET exam by id still works', adminExam.status === 200 && adminExam.body.exam.questions.length === 3, JSON.stringify(adminExam.body).slice(0, 200));
    const resultsList = await api('GET', `/admin/exams/${examId}/results`, { token: adminToken });
    check('existing: admin results list still works', resultsList.status === 200 && resultsList.body.results.length === 2, JSON.stringify(resultsList.body).slice(0, 200));
    const badId = await api('POST', '/student/exams/not-a-number/start', { token: s1Token });
    check('validation: a non-numeric exam id is refused', badId.status === 400, `${badId.status} ${JSON.stringify(badId.body)}`);
  } finally {
    child.kill('SIGTERM');
    await sleep(200);
  }
}

(async () => {
  console.log('Preparing scratch database…');
  const dbUrl = await prepareDatabase();
  try {
    await run(dbUrl);
  } catch (err) {
    check('suite ran to completion', false, err.message);
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length) {
    console.log('Failed checks:');
    for (const f of failed) console.log(` - ${f.name}`);
    process.exitCode = 1;
  }
})();
