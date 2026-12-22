const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const User = require('../models/User');

function computeRoadmapStats(user) {
  const progressMap = Object.fromEntries(user.roadmapProgress || new Map());
  const years = user.roadmap?.years || [];
  let total = 0;
  let completed = 0;

  if (years.length > 0) {
    years.forEach((yr, yi) => {
      (yr.quarters || []).forEach(q => {
        (q.topics || []).forEach(topic => {
          total += 1;
          const key = `y${yi}t-${topic}`;
          if (progressMap[key]) completed += 1;
        });
      });
    });
  } else {
    const keys = Object.keys(progressMap);
    total = keys.length;
    completed = Object.values(progressMap).filter(Boolean).length;
  }

  return {
    total,
    completed,
    percentage: total > 0 ? Math.round((completed / total) * 100) : 0
  };
}

// GET /api/profile  — get full profile
router.get('/', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    res.json(user);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// PATCH /api/profile  — update profile fields
router.patch('/', protect, async (req, res) => {
  try {
    const { name, linkedin, github, avatar } = req.body;
    const user = await User.findById(req.user._id);
    if (name) user.name = name;
    if (linkedin !== undefined) user.linkedin = linkedin;
    if (github !== undefined) user.github = github;
    if (avatar !== undefined) user.avatar = avatar;
    await user.save();
    res.json({ message: 'Profile updated', user: { name: user.name, linkedin: user.linkedin, github: user.github, avatar: user.avatar } });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/profile/portfolio  — get portfolio data
router.get('/portfolio', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    const completedTasks = user.completedTasks || [];
    const taskPoints = completedTasks.reduce((sum, t) => sum + (t.points || 0), 0);
    const roadmapStats = computeRoadmapStats(user);

    const portfolio = {
      name: user.name,
      email: user.email,
      linkedin: user.linkedin,
      github: user.github,
      avatar: user.avatar,
      careerDomain: user.careerDomain,
      skills: user.skills,
      projects: user.projectSubmissions.filter(p => p.status === 'validated'),
      interviewResults: user.interviewResults,
      assessmentCompleted: user.assessmentCompleted,
      totalProjects: user.projectSubmissions.length,
      validatedProjects: user.projectSubmissions.filter(p => p.status === 'validated').length,
      bestInterviewScore: user.interviewResults.length > 0
        ? Math.max(...user.interviewResults.map(r => r.score))
        : null,
      completedTasksCount: completedTasks.length,
      taskPoints,
      roadmapStats,
      roadmapProgress: Object.fromEntries(user.roadmapProgress || new Map()),
      joinedAt: user.createdAt
    };
    res.json(portfolio);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/profile/dashboard  — dashboard stats
router.get('/dashboard', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    const roadmapProgress = computeRoadmapStats(user);
    const completedTasks = user.completedTasks || [];
    const taskPoints = completedTasks.reduce((sum, t) => sum + (t.points || 0), 0);
    const jobApplications = user.jobApplications || [];

    res.json({
      _id: user._id,
      name: user.name,
      email: user.email,
      careerDomain: user.careerDomain,
      assessmentCompleted: user.assessmentCompleted,
      skills: user.skills,
      roadmapProgress,
      taskStats: {
        completed: completedTasks.length,
        total: 8,
        points: taskPoints
      },
      projectStats: {
        total: user.projectSubmissions.length,
        validated: user.projectSubmissions.filter(p => p.status === 'validated').length,
        pending: user.projectSubmissions.filter(p => p.status === 'pending').length
      },
      interviewStats: {
        total: user.interviewResults.length,
        bestScore: user.interviewResults.length > 0
          ? Math.max(...user.interviewResults.map(r => r.score))
          : 0,
        latestLevel: user.interviewResults.length > 0
          ? user.interviewResults[user.interviewResults.length - 1].level
          : null
      },
      applicationStats: {
        total: jobApplications.length
      },
      recentActivity: [
        ...user.projectSubmissions.slice(-3).map(p => ({
          type: 'project', title: p.title, status: p.status, date: p.submittedAt
        })),
        ...user.interviewResults.slice(-2).map(r => ({
          type: 'interview', title: `${r.domain} Interview`, status: `${r.score}% • ${r.level}`, date: r.completedAt
        })),
        ...completedTasks.slice(-3).map(t => ({
          type: 'task', title: t.title || `Task #${t.taskId}`, status: `+${t.points} pts`, date: t.completedAt
        })),
        ...jobApplications.slice(-2).map(a => ({
          type: 'application', title: `${a.jobTitle} (${a.companyName})`, status: a.status, date: a.appliedAt
        }))
      ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 6)
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
