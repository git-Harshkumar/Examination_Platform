const express = require('express');
const router = express.Router();

const { deleteQuestion, updateQuestion } = require('../controllers/adminController');
const { protect, adminOnly } = require('../middleware/auth');

router.use(protect, adminOnly);
router.patch('/:questionId', updateQuestion);
router.delete('/:questionId', deleteQuestion);

module.exports = router;
