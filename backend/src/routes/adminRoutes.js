const express = require('express');
const router = express.Router();

const {
  createExam,
  getAllExams,
  getExamById,
  getExamPaper,
  togglePublish,
  deleteExam,
  addQuestion,
  reorderQuestions,
  getExamResults,
  getResultAnswers,
} = require('../controllers/adminController');
const { protect, adminOnly } = require('../middleware/auth');

router.use(protect, adminOnly);

router.post('/', createExam);
router.get('/', getAllExams);
// More specific paths first: they must not be read as an :examId lookup.
router.get('/:examId/paper', getExamPaper);
router.get('/:examId/results/:resultId/answers', getResultAnswers);
router.get('/:examId/results', getExamResults);
router.patch('/:examId/questions/reorder', reorderQuestions);
router.get('/:examId', getExamById);
router.patch('/:examId/publish', togglePublish);
router.delete('/:examId', deleteExam);
router.post('/:examId/questions', addQuestion);

module.exports = router;
