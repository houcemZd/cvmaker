#!/usr/bin/env node
const fs = require('node:fs/promises');
const path = require('node:path');
const { loadCvJson, loadTextSource } = require('./io');
const { normalizeCv, buildFactBank, parseJobOffer, scoreCv } = require('./analyze');
const { tailorCv, diffChanges, applyReviewSelections } = require('./tailor');
const { toMarkdown, computeQualityChecks, exportFiles, createVersionFolder } = require('./output');
const {
  VALID_STATUSES,
  discoverFromSource,
  loadInbox,
  saveInbox,
  mergeDiscoveredJobs,
  applyFilters,
  updateJobs,
  appendLog,
} = require('./jobs');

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

function parseIdList(raw) {
  return String(raw || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function pickTone(raw) {
  return ['concise', 'impact', 'ats'].includes(raw) ? raw : 'concise';
}

function pickFormats(raw) {
  return typeof raw === 'string'
    ? raw.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)
    : ['md'];
}

async function tailorSingle({ cvPath, jobSource, tone, formats, reviewPath, outDir }) {
  const cv = await loadCvJson(cvPath);
  const jobText = await loadTextSource(jobSource);
  const normalizedCv = normalizeCv(cv);
  const jobReqs = parseJobOffer(jobText);
  const factBank = buildFactBank(normalizedCv);
  const score = scoreCv(normalizedCv, jobReqs);

  const candidate = tailorCv(normalizedCv, jobReqs, factBank, tone);

  let decisions = {};
  if (reviewPath) {
    const raw = await fs.readFile(path.resolve(reviewPath), 'utf8');
    decisions = JSON.parse(raw);
  }

  const finalCv = applyReviewSelections(normalizedCv, candidate, decisions);
  const changes = diffChanges(normalizedCv, candidate);
  const quality = computeQualityChecks(finalCv, factBank, jobReqs, score);

  const markdown = toMarkdown(finalCv, score, quality);
  const folder = createVersionFolder(path.resolve(outDir || 'versions'), (jobReqs.domainTerms[0] || 'job'));
  const exported = await exportFiles(folder, markdown, formats);

  await fs.writeFile(path.join(folder, 'tailored-cv.json'), JSON.stringify(finalCv, null, 2), 'utf8');
  await fs.writeFile(path.join(folder, 'analysis.json'), JSON.stringify({ score, quality, changes, jobReqs }, null, 2), 'utf8');

  return {
    score,
    quality,
    exports: exported,
    versionFolder: folder,
  };
}

function rankingForJob(cv, jobDescription) {
  const normalizedCv = normalizeCv(cv);
  const jobReqs = parseJobOffer(jobDescription || '');
  return scoreCv(normalizedCv, jobReqs).totalScore;
}

async function commandDiscover(args) {
  if (!args.source) throw new Error('discover requires --source <url|file>');
  const inbox = await loadInbox(args.inbox);
  const discovered = await discoverFromSource(args.source);
  const merged = mergeDiscoveredJobs(inbox.jobs, discovered);
  inbox.jobs = merged.jobs;
  await saveInbox(inbox);

  return {
    action: 'discover',
    inbox: inbox.path,
    discovered: discovered.length,
    added: merged.added,
    updated: merged.updated,
  };
}

async function commandInbox(args) {
  const inbox = await loadInbox(args.inbox);
  const filtered = applyFilters(inbox.jobs, {
    status: args.status,
    location: args.location,
    remote: args.remote,
    seniority: args.seniority,
    keywords: args.keywords,
  });

  const limit = Number(args.limit || 50);
  return {
    action: 'inbox',
    total: inbox.jobs.length,
    shown: Math.min(limit, filtered.length),
    jobs: filtered.slice(0, limit),
  };
}

async function commandShortlist(args) {
  const inbox = await loadInbox(args.inbox);
  let ids = parseIdList(args.ids);

  if (!ids.length && args.top) {
    if (!args.cv) throw new Error('shortlist --top requires --cv <cv.json> for ranking');
    const cv = await loadCvJson(args.cv);
    const ranked = inbox.jobs
      .filter((j) => j.status !== 'applied' && j.status !== 'rejected')
      .map((j) => ({ ...j, matchScore: rankingForJob(cv, j.description) }))
      .sort((a, b) => b.matchScore - a.matchScore);
    ids = ranked.slice(0, Number(args.top)).map((j) => j.id);
  }

  if (!ids.length) throw new Error('shortlist requires --ids or --top');

  const result = updateJobs(inbox.jobs, ids, (job) => appendLog({ ...job, status: 'shortlisted' }, 'shortlisted', { reason: 'user selection' }));
  inbox.jobs = result.jobs;
  await saveInbox(inbox);

  return {
    action: 'shortlist',
    shortlisted: result.changed,
  };
}

async function commandBatchTailor(args) {
  if (!args.cv) throw new Error('batch-tailor requires --cv <cv.json>');

  const cv = await loadCvJson(args.cv);
  const inbox = await loadInbox(args.inbox);
  const tone = pickTone(args.tone);
  const formats = pickFormats(args.formats);

  const ids = parseIdList(args.ids);
  const selected = ids.length
    ? inbox.jobs.filter((j) => ids.includes(j.id))
    : inbox.jobs.filter((j) => j.status === 'shortlisted');

  if (!selected.length) throw new Error('No selected jobs for batch-tailor. Use --ids or shortlist first.');

  const outputs = [];
  for (const job of selected) {
    const normalizedCv = normalizeCv(cv);
    const jobReqs = parseJobOffer(job.description || job.title);
    const factBank = buildFactBank(normalizedCv);
    const score = scoreCv(normalizedCv, jobReqs);
    const candidate = tailorCv(normalizedCv, jobReqs, factBank, tone);
    const finalCv = applyReviewSelections(normalizedCv, candidate, {});
    const quality = computeQualityChecks(finalCv, factBank, jobReqs, score);

    const markdown = toMarkdown(finalCv, score, quality);
    const folder = createVersionFolder(path.resolve(args.out || 'versions'), `${job.company}-${job.title}`);
    const exported = await exportFiles(folder, markdown, formats);

    await fs.writeFile(path.join(folder, 'tailored-cv.json'), JSON.stringify(finalCv, null, 2), 'utf8');
    await fs.writeFile(path.join(folder, 'analysis.json'), JSON.stringify({ score, quality, job }, null, 2), 'utf8');

    outputs.push({
      jobId: job.id,
      title: job.title,
      company: job.company,
      score: score.totalScore,
      gaps: score.gaps,
      folder,
      exports: exported,
    });
  }

  const outputById = new Map(outputs.map((o) => [o.jobId, o]));
  const updated = updateJobs(inbox.jobs, selected.map((j) => j.id), (job) => {
    const result = outputById.get(job.id);
    return appendLog({
      ...job,
      status: 'tailored',
      lastTailoredAt: new Date().toISOString(),
      lastMatchScore: result ? result.score : job.lastMatchScore,
    }, 'tailored', { folder: result ? result.folder : '' });
  });

  inbox.jobs = updated.jobs;
  await saveInbox(inbox);

  return {
    action: 'batch-tailor',
    count: outputs.length,
    outputs: outputs.sort((a, b) => b.score - a.score),
  };
}

async function commandTrack(args) {
  const ids = parseIdList(args.ids || args.id);
  if (!ids.length) throw new Error('track requires --id or --ids');

  if (args.status && !VALID_STATUSES.has(args.status)) {
    throw new Error(`Invalid status. Use one of: ${[...VALID_STATUSES].join(', ')}`);
  }

  const inbox = await loadInbox(args.inbox);
  const updated = updateJobs(inbox.jobs, ids, (job) => {
    const next = {
      ...job,
      status: args.status || job.status,
      notes: args.note ? [...(job.notes || []), { text: args.note, at: new Date().toISOString() }] : (job.notes || []),
      reminders: args.reminder ? [...(job.reminders || []), { dueAt: args.reminder, status: 'pending' }] : (job.reminders || []),
    };
    return appendLog(next, 'track-update', {
      status: next.status,
      note: Boolean(args.note),
      reminder: args.reminder || null,
    });
  });

  inbox.jobs = updated.jobs;
  await saveInbox(inbox);

  return {
    action: 'track',
    updated: updated.changed,
  };
}

async function commandApply(args) {
  const ids = parseIdList(args.ids || args.id);
  if (!ids.length) throw new Error('apply requires --id or --ids');

  if (args.confirm !== 'YES_APPLY') {
    throw new Error('apply requires explicit confirmation: --confirm YES_APPLY');
  }

  const inbox = await loadInbox(args.inbox);
  const updated = updateJobs(inbox.jobs, ids, (job) => {
    const next = {
      ...job,
      status: 'applied',
      appliedAt: new Date().toISOString(),
      notes: args.note ? [...(job.notes || []), { text: args.note, at: new Date().toISOString() }] : (job.notes || []),
    };
    return appendLog(next, 'apply-confirmed', {
      applyMethod: job.applyMethod,
      link: job.link,
      autoSubmitted: false,
    });
  });

  inbox.jobs = updated.jobs;
  await saveInbox(inbox);

  return {
    action: 'apply',
    applied: updated.changed,
    message: 'Applications marked as applied with manual confirmation. No auto-submit was performed.',
  };
}

function printUsage() {
  console.log([
    'Usage:',
    '  node src/index.js --cv <cv.json> --job <job.txt|job.pdf|url> [--tone concise|impact|ats] [--formats md,pdf,docx]',
    '  node src/index.js tailor --cv <cv.json> --job <source> [--review decisions.json]',
    '  node src/index.js discover --source <url|file> [--inbox data/jobs-inbox.json]',
    '  node src/index.js inbox [--status ... --keywords a,b --location x --remote true|false --seniority ...]',
    '  node src/index.js shortlist --ids <id1,id2> | --top <n> --cv <cv.json>',
    '  node src/index.js batch-tailor --cv <cv.json> [--ids id1,id2] [--tone ... --formats ...]',
    '  node src/index.js track --id <id> [--status new|shortlisted|tailored|applied|rejected] [--note ...] [--reminder YYYY-MM-DD]',
    '  node src/index.js apply --id <id> --confirm YES_APPLY [--note ...]',
  ].join('\n'));
}

async function run() {
  const argv = process.argv.slice(2);
  const command = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'tailor';
  const args = parseArgs(command === 'tailor' && argv[0] !== 'tailor' ? argv : argv.slice(1));

  if (command === 'tailor') {
    if (!args.cv || !args.job) {
      printUsage();
      process.exit(1);
    }

    const result = await tailorSingle({
      cvPath: args.cv,
      jobSource: args.job,
      tone: pickTone(args.tone),
      formats: pickFormats(args.formats),
      reviewPath: args.review && args.review !== true ? args.review : '',
      outDir: args.out,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === 'discover') {
    console.log(JSON.stringify(await commandDiscover(args), null, 2));
    return;
  }

  if (command === 'inbox') {
    console.log(JSON.stringify(await commandInbox(args), null, 2));
    return;
  }

  if (command === 'shortlist') {
    console.log(JSON.stringify(await commandShortlist(args), null, 2));
    return;
  }

  if (command === 'batch-tailor') {
    console.log(JSON.stringify(await commandBatchTailor(args), null, 2));
    return;
  }

  if (command === 'track') {
    console.log(JSON.stringify(await commandTrack(args), null, 2));
    return;
  }

  if (command === 'apply') {
    console.log(JSON.stringify(await commandApply(args), null, 2));
    return;
  }

  printUsage();
  process.exit(1);
}

run().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
