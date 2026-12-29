const express = require('express');
const router  = express.Router();

const {
  getAvailableExams,
  startExam,
  saveAnswer,
  submitExam,
  getMyResults,
  getMyResultById,
} = require('../controllers/studentController');

const { protect, studentOnly } = require('../middleware/auth');

router.use(protect, studentOnly);

router.get ('/',                      getAvailableExams);
router.post('/:examId/start',         startExam);
// Save one answer as the candidate selects it (autosave / resume support).
router.put ('/:examId/answers',       saveAnswer);
router.post('/:examId/submit',        submitExam);
router.get ('/results',               getMyResults);
router.get ('/results/:resultId',     getMyResultById);

module.exports = router;
