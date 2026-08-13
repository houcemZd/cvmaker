#!/usr/bin/env node
const fs = require('node:fs/promises');
const path = require('node:path');
const { loadCvJson, loadTextSource } = require('./io');
const { normalizeCv, buildFactBank, parseJobOffer, scoreCv } = require('./analyze');
const { tailorCv, diffChanges, applyReviewSelections } = require('./tailor');
const { toMarkdown, computeQualityChecks, exportFiles, createVersionFolder } = require('./output');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key.startsWith('--')) {
      args[key.slice(2)] = value && !value.startsWith('--') ? value : true;
      if (args[key.slice(2)] !== true) i++;
    }
  }
  return args;
}

async function run() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.cv || !args.job) {
    console.log('Usage: node src/index.js --cv <cv.json> --job <job.txt|job.pdf|url> [--tone concise|impact|ats] [--formats md,pdf,docx] [--review decisions.json] [--out versions]');
    process.exit(1);
  }

  const cv = await loadCvJson(args.cv);
  const jobText = await loadTextSource(args.job);
  const normalizedCv = normalizeCv(cv);
  const jobReqs = parseJobOffer(jobText);
  const factBank = buildFactBank(normalizedCv);
  const score = scoreCv(normalizedCv, jobReqs);

  const tone = ['concise', 'impact', 'ats'].includes(args.tone) ? args.tone : 'concise';
  const candidate = tailorCv(normalizedCv, jobReqs, factBank, tone);

  let decisions = {};
  if (args.review && args.review !== true) {
    const raw = await fs.readFile(path.resolve(args.review), 'utf8');
    decisions = JSON.parse(raw);
  }

  const finalCv = applyReviewSelections(normalizedCv, candidate, decisions);
  const changes = diffChanges(normalizedCv, candidate);
  const quality = computeQualityChecks(finalCv, factBank, jobReqs, score);

  const markdown = toMarkdown(finalCv, score, quality);
  const formats = typeof args.formats === 'string'
    ? args.formats.split(',').map((x) => x.trim().toLowerCase())
    : ['md'];

  const outBase = path.resolve(args.out || 'versions');
  const folder = createVersionFolder(outBase, (jobReqs.domainTerms[0] || 'job'));
  const exported = await exportFiles(folder, markdown, formats);

  await fs.writeFile(path.join(folder, 'tailored-cv.json'), JSON.stringify(finalCv, null, 2), 'utf8');
  await fs.writeFile(path.join(folder, 'analysis.json'), JSON.stringify({ score, quality, changes, jobReqs }, null, 2), 'utf8');

  console.log(JSON.stringify({
    score,
    quality,
    exports: exported,
    versionFolder: folder,
  }, null, 2));
}

run().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
