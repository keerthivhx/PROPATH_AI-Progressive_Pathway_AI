const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const User = require('../models/User');
const { validateJobDescription } = require('../services/aiService');

// POST /api/jd/validate  — validate a job description
router.post('/validate', protect, async (req, res) => {
  try {
    const { jobDescription } = req.body;
    if (!jobDescription || jobDescription.trim().length < 30)
      return res.status(400).json({ message: 'Please provide a complete job description (minimum 30 characters)' });
    const result = await validateJobDescription(jobDescription);
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/jd/apply  — apply to a validated job directly inside ProPath Portal
router.post('/apply', protect, async (req, res) => {
  try {
    const { jobTitle, companyName, applyUrl, validationScore, overallValidity, coverNote } = req.body;
    if (!jobTitle)
      return res.status(400).json({ message: 'Job title is required' });
    if (overallValidity === 'Invalid/Suspicious' || Number(validationScore) < 40)
      return res.status(400).json({ message: 'Cannot apply to an Invalid or Suspicious job description' });

    const user = await User.findById(req.user._id);
    const application = {
      jobTitle,
      companyName: companyName || 'Verified Company',
      applyUrl: applyUrl || '',
      validationScore: Number(validationScore) || 0,
      overallValidity: overallValidity || 'Valid',
      coverNote: (coverNote || '').trim(),
      status: 'Applied via ProPath'
    };
    user.jobApplications.push(application);
    await user.save();

    res.json({
      message: 'Application submitted via ProPath Portal!',
      application: user.jobApplications[user.jobApplications.length - 1],
      applications: user.jobApplications
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/jd/applications  — list jobs user applied to in ProPath Portal
router.get('/applications', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('jobApplications');
    res.json((user.jobApplications || []).slice().reverse());
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
