const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizeCv, buildFactBank, parseJobOffer, scoreCv } = require('../src/analyze');
const { tailorCv, applyReviewSelections } = require('../src/tailor');
const { computeQualityChecks } = require('../src/output');

const cv = {
  summary: 'Node.js developer building APIs with PostgreSQL',
  skills: ['Node.js', 'JavaScript', 'React', 'PostgreSQL'],
  experience: [
    { role: 'Dev', company: 'A', bullets: ['Built REST APIs', 'Worked with Docker'] }
  ],
  projects: [],
  education: []
};

const jobText = `
Required: Node.js JavaScript PostgreSQL
Preferred: React Docker
Responsibilities: build APIs
`;

test('scores and tailors CV', () => {
  const normalized = normalizeCv(cv);
  const reqs = parseJobOffer(jobText);
  const factBank = buildFactBank(normalized);
  const score = scoreCv(normalized, reqs);
  const tailored = tailorCv(normalized, reqs, factBank, 'concise');

  assert.ok(score.totalScore > 0.5);
  assert.ok(tailored.summary.includes('Core strengths'));
  assert.equal(tailored.skills[0], 'Node.js');
});

test('review decisions can reject section changes', () => {
  const normalized = normalizeCv(cv);
  const changed = { ...normalized, summary: 'Changed summary' };
  const reviewed = applyReviewSelections(normalized, changed, { summary: false });
  assert.equal(reviewed.summary, normalized.summary);
});

test('quality checks return expected fields', () => {
  const normalized = normalizeCv(cv);
  const reqs = parseJobOffer(jobText);
  const factBank = buildFactBank(normalized);
  const score = scoreCv(normalized, reqs);
  const quality = computeQualityChecks(normalized, factBank, reqs, score);

  assert.equal(typeof quality.atsCoverage, 'number');
  assert.equal(typeof quality.avgWordsPerSentence, 'number');
  assert.ok(Array.isArray(quality.unknownTerms));
});
