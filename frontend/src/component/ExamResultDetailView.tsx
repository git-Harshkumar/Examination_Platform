import type { FC } from 'react';
import { PASS_MARK, fmtDateTime, fmtDuration, pct, scoreTone } from '../lib/format';

export interface ResultSummary {
  id: number;
  exam_title: string;
  score: number;
  total_marks: number;
  percentage: string;
  submitted_at: string | null;
  duration_mins: number;
}

export interface ResultResponseItem {
  question_id: number;
  question: string;
  marks: number;
  selected_answer: string | null;
  correct_answer: string;
  is_correct: boolean;
}

interface ExamResultDetailViewProps {
  result: ResultSummary;
  responses: ResultResponseItem[];
  onAllResults: () => void;
  onDashboard: () => void;
  /** e.g. "← Back to Results" when embedded in the list page */
  topBack?: { label: string; onClick: () => void };
}

const ExamResultDetailView: FC<ExamResultDetailViewProps> = ({
  result,
  responses,
  onAllResults,
  onDashboard,
  topBack,
}) => {
  const percentage = pct(result.percentage);
  const tone = scoreTone(percentage);
  const toneColor = tone === 'ok' ? '#1c6b3a' : tone === 'warn' ? '#8a5a05' : '#a52a22';
  const correct = responses.filter((r) => r.is_correct).length;
  const attempted = responses.filter((r) => r.selected_answer).length;
  const skipped = responses.length - attempted;
  const wrong = attempted - correct;

  const downloadReport = () => {
    const answerRows = responses
      .map(
        (r, i) => `
      <tr>
        <td style="padding:9px 12px;border-bottom:1px solid #e4e9ef;color:#5a6472;font-family:ui-monospace,monospace">${i + 1}</td>
        <td style="padding:9px 12px;border-bottom:1px solid #e4e9ef">${r.question}</td>
        <td style="padding:9px 12px;border-bottom:1px solid #e4e9ef;color:${r.is_correct ? '#1c6b3a' : '#333c49'}">
          ${r.selected_answer || '<em style="color:#7d8795">Not answered</em>'}
        </td>
        <td style="padding:9px 12px;border-bottom:1px solid #e4e9ef">${r.correct_answer}</td>
        <td style="padding:9px 12px;border-bottom:1px solid #e4e9ef;font-weight:700;color:${r.is_correct ? '#1c6b3a' : '#a52a22'}">
          ${r.is_correct ? 'Correct' : 'Incorrect'}
        </td>
        <td style="padding:9px 12px;border-bottom:1px solid #e4e9ef;text-align:right;font-variant-numeric:tabular-nums">
          ${r.is_correct ? r.marks : 0} / ${r.marks}
        </td>
      </tr>`
      )
      .join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Result statement — ${result.exam_title}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: "Segoe UI", Arial, Helvetica, sans-serif; color: #12161c; font-size: 13px; }
  .wrap { max-width: 880px; margin: 0 auto; padding: 36px 32px; }
  .band { background: #0f2f52; color: #fff; padding: 10px 14px; font-size: 10px;
          letter-spacing: .1em; text-transform: uppercase; }
  .head { padding: 18px 0 16px; border-bottom: 2px solid #12161c; margin-bottom: 20px; }
  .head h1 { font-size: 20px; letter-spacing: -0.01em; }
  .head p { color: #5a6472; font-size: 12px; margin-top: 4px; }
  .grid { display: grid; grid-template-columns: 150px 1fr; border: 1px solid #d3d9e2; margin-bottom: 22px; }
  .figure { padding: 18px; text-align: center; border-right: 1px solid #d3d9e2; background: #f7f9fb; }
  .figure .pct { font-size: 34px; font-weight: 700; color: ${toneColor}; line-height: 1; }
  .figure .cap { font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: #7d8795; margin-top: 4px; }
  .facts { padding: 14px 18px; }
  table.facts-table { width: 100%; border-collapse: collapse; }
  table.facts-table td { padding: 4px 0; }
  table.facts-table td:first-child { color: #5a6472; width: 45%; }
  table.facts-table td:last-child { text-align: right; font-weight: 600; }
  h2 { font-size: 13px; letter-spacing: .06em; text-transform: uppercase; margin-bottom: 8px; color: #333c49; }
  table.sheet { width: 100%; border-collapse: collapse; font-size: 12px; }
  table.sheet thead th { background: #f1f4f8; text-align: left; padding: 8px 12px;
    border-bottom: 1px solid #d3d9e2; font-size: 10px; letter-spacing: .06em; text-transform: uppercase; color: #5a6472; }
  .foot { margin-top: 26px; padding-top: 12px; border-top: 1px solid #d3d9e2; color: #7d8795; font-size: 11px; }
</style>
</head>
<body>
<div class="band">Online Examination System · Result statement</div>
<div class="wrap">
  <div class="head">
    <h1>${result.exam_title}</h1>
    <p>Candidate copy · Submitted ${result.submitted_at ? new Date(result.submitted_at).toLocaleString() : '—'}</p>
  </div>

  <div class="grid">
    <div class="figure">
      <div class="pct">${result.percentage}%</div>
      <div class="cap">Percentage</div>
    </div>
    <div class="facts">
      <table class="facts-table">
        <tr><td>Marks obtained</td><td>${result.score} / ${result.total_marks}</td></tr>
        <tr><td>Questions</td><td>${responses.length}</td></tr>
        <tr><td>Correct</td><td>${correct}</td></tr>
        <tr><td>Incorrect</td><td>${wrong}</td></tr>
        <tr><td>Not answered</td><td>${skipped}</td></tr>
        <tr><td>Result</td><td>${percentage >= PASS_MARK ? 'PASS' : 'FAIL'} (pass mark ${PASS_MARK}%)</td></tr>
      </table>
    </div>
  </div>

  <h2>Answer sheet</h2>
  <table class="sheet">
    <thead>
      <tr>
        <th style="width:34px">#</th>
        <th>Question</th>
        <th style="width:150px">Answer given</th>
        <th style="width:150px">Correct answer</th>
        <th style="width:80px">Result</th>
        <th style="width:70px;text-align:right">Marks</th>
      </tr>
    </thead>
    <tbody>${answerRows}</tbody>
  </table>

  <div class="foot">
    Generated ${new Date().toLocaleString()} · Online Examination System
  </div>
</div>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=950,height=750');
    if (!win) {
      alert('Allow pop-ups in your browser to download the result statement.');
      return;
    }
    win.document.write(html);
    win.document.close();
    win.onload = () => win.print();
  };

  return (
    <div>
      {topBack && (
        <div className="crumbs">
          <button type="button" onClick={topBack.onClick}>
            {topBack.label}
          </button>
        </div>
      )}

      <div className="page-head">
        <div>
          <h1 className="page-title">Result statement</h1>
          <p className="page-sub">Question-wise outcome for this attempt.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn" onClick={downloadReport}>
            Print / save as PDF
          </button>
          <button type="button" className="btn" onClick={onAllResults}>
            All my results
          </button>
          <button type="button" className="btn" onClick={onDashboard}>
            Examinations
          </button>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Score summary</span>
          <span className="panel-note">
            {result.submitted_at ? `Submitted ${fmtDateTime(result.submitted_at)}` : 'Not submitted'}
          </span>
        </div>

        <div className="score-panel">
          <div className="score-figure">
            <span className="score-pct" style={{ color: toneColor }}>
              {result.percentage}%
            </span>
            <span className="score-caption">Percentage</span>
            <span
              className={percentage >= PASS_MARK ? 'badge badge-ok' : 'badge badge-bad'}
              style={{ marginTop: 4 }}
            >
              {percentage >= PASS_MARK ? 'Pass' : 'Fail'}
            </span>
          </div>

          <div className="score-detail">
            <h2>{result.exam_title}</h2>
            <p className="exam-line">
              Duration {fmtDuration(result.duration_mins)} · Pass mark {PASS_MARK}%
            </p>

            <dl className="meta-list" style={{ rowGap: 6 }}>
              <div>
                <dt>Marks obtained</dt>
                <dd className="mono">
                  {result.score} / {result.total_marks}
                </dd>
              </div>
              <div>
                <dt>Questions</dt>
                <dd>{responses.length}</dd>
              </div>
              <div>
                <dt>Correct</dt>
                <dd style={{ color: '#1c6b3a' }}>{correct}</dd>
              </div>
              <div>
                <dt>Incorrect</dt>
                <dd style={{ color: '#a52a22' }}>{wrong}</dd>
              </div>
              <div>
                <dt>Not answered</dt>
                <dd>{skipped}</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Answer sheet</span>
          <span className="panel-note">Correct answers are shown against each question</span>
        </div>

        {responses.length === 0 ? (
          <div className="empty-state">
            <h3>No answer sheet available</h3>
            <p>The API did not return a question-wise breakdown for this result.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th style={{ width: 44 }}>#</th>
                  <th>Question</th>
                  <th style={{ width: '20%' }}>Answer given</th>
                  <th style={{ width: '20%' }}>Correct answer</th>
                  <th style={{ width: 100 }}>Result</th>
                  <th className="num" style={{ width: 90 }}>Marks</th>
                </tr>
              </thead>
              <tbody>
                {responses.map((r, i) => (
                  <tr key={r.question_id} className="answer-row">
                    <td className="mono">{i + 1}</td>
                    <td>{r.question}</td>
                    <td>
                      {r.selected_answer ? (
                        <span style={{ color: r.is_correct ? '#1c6b3a' : '#333c49' }}>{r.selected_answer}</span>
                      ) : (
                        <span className="answer-muted">Not answered</span>
                      )}
                    </td>
                    <td>{r.correct_answer}</td>
                    <td>
                      <span className={r.is_correct ? 'answer-flag correct' : 'answer-flag wrong'}>
                        {r.is_correct ? 'Correct' : 'Incorrect'}
                      </span>
                    </td>
                    <td className="num">
                      {r.is_correct ? r.marks : 0} / {r.marks}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5}>Total awarded</td>
                  <td className="num">
                    {result.score} / {result.total_marks}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default ExamResultDetailView;
