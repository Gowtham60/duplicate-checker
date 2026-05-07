const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// In-memory store — AI kita running list
const issueStore = [];

// ── Similarity helpers ──────────────────────────────────────────────
function normalize(str) {
  return (str || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
}

function tokenize(str) {
  const stopwords = new Set(['the','a','an','is','are','was','were','has','have','been','be',
    'to','of','and','in','on','at','it','this','that','for','with','not','do','does','did','has']);
  return normalize(str).split(' ').filter(w => w.length > 1 && !stopwords.has(w));
}

function jaccardSimilarity(a, b) {
  const setA = new Set(tokenize(a));
  const setB = new Set(tokenize(b));
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;
  const intersection = [...setA].filter(x => setB.has(x)).length;
  const union = new Set([...setA, ...setB]).size;
  return intersection / union;
}

function bigramSimilarity(a, b) {
  function bigrams(str) {
    const n = normalize(str);
    const bg = new Set();
    for (let i = 0; i < n.length - 1; i++) bg.add(n.slice(i, i + 2));
    return bg;
  }
  const bA = bigrams(a), bB = bigrams(b);
  if (bA.size === 0 && bB.size === 0) return 1;
  if (bA.size === 0 || bB.size === 0) return 0;
  const common = [...bA].filter(x => bB.has(x)).length;
  return (2 * common) / (bA.size + bB.size);
}

function combinedScore(newTitle, newDesc, existingTitle, existingDesc) {
  const titleScore = Math.max(
    jaccardSimilarity(newTitle, existingTitle),
    bigramSimilarity(newTitle, existingTitle)
  );

  // Description both empty → title alone decide
  if (!newDesc && !existingDesc) {
    return titleScore;
  }

  // One has description, other doesn't → not duplicate
  if (!newDesc || !existingDesc) {
    return titleScore * 0.4;
  }

  const descScore = Math.max(
    jaccardSimilarity(newDesc, existingDesc),
    bigramSimilarity(newDesc, existingDesc)
  );

  // Both title AND description must be similar for duplicate
  // Title: 40%, Description: 60% — description matters more!
  return titleScore * 0.4 + descScore * 0.6;
}

// ── POST /raise-issue ────────────────────────────────────────────────
// Mendix calls this every time user tries to create an issue.
// Server checks against its own memory — no DB retrieve needed!
//
// Request:
// {
//   "title": "fan blade broken",
//   "description": "the blade is not working"
// }
//
// Response:
// {
//   "isDuplicate": true/false,
//   "similarityScore": 0.95,
//   "matchedIssueId": "abc123",
//   "matchedIssueTitle": "fan blade broken",
//   "message": "This issue has already been raised (#1: fan blade broken)"
// }

app.post('/raise-issue', (req, res) => {
  const { title, description } = req.body;

  if (!title) {
    return res.status(400).json({ error: 'title is required' });
  }

  const THRESHOLD = 0.45;
  let bestMatch = null;
  let bestScore = 0;

  // Compare against ALL issues in memory
  for (const existing of issueStore) {
    const score = combinedScore(title, description, existing.title, existing.description);
    if (score > bestScore) {
      bestScore = score;
      bestMatch = existing;
    }
  }

  // Duplicate found!
  if (bestScore >= THRESHOLD && bestMatch) {
    return res.json({
      isDuplicate: true,
      similarityScore: Math.round(bestScore * 100) / 100,
      matchedIssueId: bestMatch.id,
      matchedIssueTitle: bestMatch.title,
      message: `This issue has already been raised (#${bestMatch.issueNumber}: ${bestMatch.title})`
    });
  }

  // Not duplicate — add to memory store
  const newIssue = {
    id: Date.now().toString(),
    issueNumber: issueStore.length + 1,
    title,
    description: description || '',
    createdAt: new Date().toISOString()
  };
  issueStore.push(newIssue);

  return res.json({
    isDuplicate: false,
    similarityScore: Math.round(bestScore * 100) / 100,
    matchedIssueId: null,
    matchedIssueTitle: null,
    message: null
  });
});

// ── GET /issues — see all stored issues (debug)
app.get('/issues', (req, res) => {
  res.json({ count: issueStore.length, issues: issueStore });
});

// ── DELETE /reset — clear all issues (for testing)
app.delete('/reset', (req, res) => {
  issueStore.length = 0;
  res.json({ message: 'All issues cleared' });
});

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok', issueCount: issueStore.length }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Duplicate checker running on port ${PORT}`));
