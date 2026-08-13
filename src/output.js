const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { tokenize } = require('./text');

const execFileAsync = promisify(execFile);

function toMarkdown(cv, score, quality) {
  const lines = [];
  lines.push(`# Tailored CV`);
  lines.push('');
  lines.push(`## Match score`);
  lines.push(`- Overall: ${Math.round(score.totalScore * 100)}%`);
  lines.push(`- Must-have coverage: ${score.atsCoverage}/${score.atsTotal}`);
  lines.push(`- Strengths: ${score.strengths.join(', ') || 'N/A'}`);
  lines.push(`- Gaps: ${score.gaps.join(', ') || 'N/A'}`);
  lines.push('');
  lines.push(`## Quality checks`);
  lines.push(`- Potential unsupported terms: ${quality.unknownTerms.length}`);
  lines.push(`- ATS coverage: ${quality.atsCoverage}%`);
  lines.push(`- Readability (avg words/sentence): ${quality.avgWordsPerSentence}`);
  lines.push('');

  lines.push('## Summary');
  lines.push(cv.summary || '');
  lines.push('');

  lines.push('## Skills');
  for (const skill of cv.skills || []) lines.push(`- ${skill}`);
  lines.push('');

  lines.push('## Experience');
  for (const exp of cv.experience || []) {
    lines.push(`### ${exp.role || ''} — ${exp.company || ''}`.trim());
    for (const bullet of exp.bullets || []) lines.push(`- ${bullet}`);
    lines.push('');
  }

  lines.push('## Projects');
  for (const project of cv.projects || []) {
    lines.push(`### ${project.name || ''}`);
    if (project.description) lines.push(project.description);
    for (const bullet of project.bullets || []) lines.push(`- ${bullet}`);
    lines.push('');
  }

  lines.push('## Education');
  for (const edu of cv.education || []) {
    lines.push(`- ${[edu.degree, edu.school].filter(Boolean).join(' — ')}`);
  }

  return lines.join('\n');
}

function computeQualityChecks(tailoredCv, factBank, jobReqs, score) {
  const text = [
    tailoredCv.summary,
    (tailoredCv.skills || []).join(' '),
    (tailoredCv.experience || []).flatMap((e) => e.bullets || []).join(' '),
    (tailoredCv.projects || []).flatMap((p) => p.bullets || []).join(' '),
  ].join(' ');

  const tokens = tokenize(text);
  const unknownTerms = [...new Set(tokens.filter((t) => !factBank.has(t) && !jobReqs.domainTerms.includes(t)))].slice(0, 30);

  const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const avgWordsPerSentence = sentences.length
    ? Number((tokens.length / sentences.length).toFixed(2))
    : 0;

  const atsCoverage = score.atsTotal ? Math.round((score.atsCoverage / score.atsTotal) * 100) : 100;

  return {
    unknownTerms,
    avgWordsPerSentence,
    atsCoverage,
  };
}

async function exportFiles(outputDir, markdownText, includeFormats = []) {
  await fs.mkdir(outputDir, { recursive: true });
  const mdPath = path.join(outputDir, 'tailored-cv.md');
  await fs.writeFile(mdPath, markdownText, 'utf8');

  const result = { markdown: mdPath };

  if (includeFormats.includes('pdf')) {
    const pdfPath = path.join(outputDir, 'tailored-cv.pdf');
    try {
      await execFileAsync('pandoc', [mdPath, '-o', pdfPath]);
      result.pdf = pdfPath;
    } catch (_) {
      result.pdf = 'pandoc not available; PDF export skipped';
    }
  }

  if (includeFormats.includes('docx')) {
    const docxPath = path.join(outputDir, 'tailored-cv.docx');
    try {
      await execFileAsync('pandoc', [mdPath, '-o', docxPath]);
      result.docx = docxPath;
    } catch (_) {
      result.docx = 'pandoc not available; DOCX export skipped';
    }
  }

  return result;
}

function createVersionFolder(baseDir, jobTitleHint = 'job') {
  const safe = (jobTitleHint || 'job').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'job';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(baseDir, `${stamp}-${safe}`);
}

module.exports = {
  toMarkdown,
  computeQualityChecks,
  exportFiles,
  createVersionFolder,
};
