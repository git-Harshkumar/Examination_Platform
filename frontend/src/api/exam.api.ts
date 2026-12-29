import API from './axios';

export interface QuestionPayload {
  content: string;
  type?: 'mcq';
  marks?: number;
  order_no?: number;
  options: { content: string; is_correct: boolean }[];
}

export interface ExamPayload {
  title: string;
  description?: string;
  duration_mins: number;
  starts_at: string;
  ends_at: string;
  /** Marks deducted for each wrong answer. 0 (the default) means none. */
  negative_marks?: number;
  /** Serve the paper in a per-candidate shuffled order. */
  shuffle_questions?: boolean;
}

export interface SubmitExamPayload {
  result_id: number;
  answers: { question_id: number; selected_option_id: number | null }[];
}

/** One saved answer for the current attempt. */
export interface SavedAnswer {
  question_id: number;
  selected_option_id: number | null;
  marked_for_review: boolean;
  updated_at: string;
}

export interface SaveAnswerPayload {
  question_id: number;
  /** Omit to keep the stored answer; send null to clear it. */
  selected_option_id?: number | null;
  marked_for_review?: boolean;
}

export interface QuestionEditPayload {
  content?: string;
  marks?: number;
  order_no?: number;
  /** Send the full option set; items with an id are updated in place. */
  options?: { id?: number; content: string; is_correct: boolean }[];
}

// ── Admin ─────────────────────────────────────────────────────────────────────
export const createExam      = (data: ExamPayload)                          => API.post('/admin/exams', data);
export const getAllExams      = ()                                           => API.get('/admin/exams');
export const getExamById      = (examId: number | string)                   => API.get(`/admin/exams/${examId}`);
export const getExamPaper     = (examId: number | string)                   => API.get(`/admin/exams/${examId}/paper`);
export const togglePublish    = (examId: number | string)                   => API.patch(`/admin/exams/${examId}/publish`);
export const deleteExam       = (examId: number | string)                   => API.delete(`/admin/exams/${examId}`);
export const addQuestion      = (examId: number | string, data: QuestionPayload) => API.post(`/admin/exams/${examId}/questions`, data);
export const updateQuestion   = (questionId: number | string, data: QuestionEditPayload) => API.patch(`/admin/questions/${questionId}`, data);
export const reorderQuestions = (examId: number | string, order: number[])   => API.patch(`/admin/exams/${examId}/questions/reorder`, { order });
export const deleteQuestion   = (questionId: number | string)               => API.delete(`/admin/questions/${questionId}`);
export const getExamResults   = (examId: number | string)                   => API.get(`/admin/exams/${examId}/results`);
export const getResultAnswers = (examId: number | string, resultId: number | string) =>
  API.get(`/admin/exams/${examId}/results/${resultId}/answers`);

// ── Student ───────────────────────────────────────────────────────────────────
export const getAvailableExams = ()                                         => API.get('/student/exams');
export const startExam         = (examId: number | string)                  => API.post(`/student/exams/${examId}/start`);
export const saveAnswer        = (examId: number | string, data: SaveAnswerPayload) =>
  API.put(`/student/exams/${examId}/answers`, data);
export const submitExam        = (examId: number | string, data: SubmitExamPayload) => API.post(`/student/exams/${examId}/submit`, data);
export const getMyResults      = ()                                         => API.get('/student/exams/results');
export const getMyResultById   = (resultId: number | string)                => API.get(`/student/exams/results/${resultId}`);
