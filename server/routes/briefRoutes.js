const express = require('express');
const router = express.Router();
const Brief = require('../models/Brief');
const { protect } = require('../middleware/authMiddleware');

router.get('/', protect, async (req, res) => {
  try {
    // Find the latest brief for this user
    const brief = await Brief.findOne({ userId: req.user.id }).sort({ date: -1 });
    
    if (!brief) {
      return res.status(404).json({ message: 'No brief found' });
    }
    
    res.json(brief);
  } catch (error) {
    console.error('Error fetching brief:', error);
    res.status(500).json({ message: 'Server error fetching brief' });
  }
});

module.exports = router;
