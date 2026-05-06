const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// ── Similarity helpers ──────────────────────────────────────────────
function normalize(str) {
  return (str || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
}

function tokenize(str) {
  const stopwords = new Set(['the','a','an','is','are','was','were','has','have','been','be',
    'to','of','and','in','on','at','it','this','that','for','with','not','do','does','did']);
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
  const descScore = (newDesc && existingDesc)
    ? Math.max(jaccardSimilarity(newDesc, existingDesc), bigramSimilarity(newDesc, existingDesc))
    : 0.3;
  return titleScore * 0.7 + descScore * 0.3;
}

// ── POST /check-duplicate ───────────────────────────────────────────
//
// Request body (from Mendix):
// {
//   "newIssue": {
//     "title": "Fan wings broken",
//     "description": "The wings are not working"
//   },
//   "existingIssues": [
//     { "id": "1", "title": "Fan wings are broken", "description": "Wings not working" },
//     { "id": "2", "title": "Motor overheating", "description": "Motor gets too hot" }
//   ],
//   "threshold": 0.45   // optional, default 0.45
// }
//
// Response to Mendix:
// {
//   "isDuplicate": true,
//   "similarityScore": 0.82,
//   "matchedIssueId": "1",
//   "matchedIssueTitle": "Fan wings are broken",
//   "message": "This issue has already been raised (#1: Fan wings are broken)"
// }

app.post('/check-duplicate', (req, res) => {
  const { newIssue, existingIssues, threshold } = req.body;

  // Validate input
  if (!newIssue || !newIssue.title) {
    return res.status(400).json({ error: 'newIssue.title is required' });
  }
  if (!Array.isArray(existingIssues) || existingIssues.length === 0) {
    return res.json({ isDuplicate: false, similarityScore: 0, matchedIssueId: null, matchedIssueTitle: null, message: null });
  }

  const THRESHOLD = threshold || 0.45;
  let bestMatch = null;
  let bestScore = 0;

  for (const existing of existingIssues) {
    const score = combinedScore(newIssue.title, newIssue.description, existing.title, existing.description);
    if (score > bestScore) {
      bestScore = score;
      bestMatch = existing;
    }
  }

  if (bestScore >= THRESHOLD && bestMatch) {
    return res.json({
      isDuplicate: true,
      similarityScore: Math.round(bestScore * 100) / 100,
      matchedIssueId: bestMatch.id,
      matchedIssueTitle: bestMatch.title,
      message: `This issue has already been raised (#${bestMatch.id}: ${bestMatch.title})`
    });
  }

  return res.json({
    isDuplicate: false,
    similarityScore: Math.round(bestScore * 100) / 100,
    matchedIssueId: null,
    matchedIssueTitle: null,
    message: null
  });
});

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok' }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Duplicate checker running on port ${PORT}`));