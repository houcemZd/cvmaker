const fs = require('node:fs/promises');
const path = require('node:path');

const { loadCvJson, loadTextSource } = require('./io');
const { normalizeCv, buildFactBank, parseJobOffer, scoreCv } = require('./analyze');
const { tailorCv, diffChanges, applyReviewSelections } = require('./tailor');
const { toMarkdown, computeQualityChecks } = require('./output');
const {
  VALID_STATUSES,
  discoverFromSource,
  mergeDiscoveredJobs,
  applyFilters,
  updateJobs,
  appendLog,
} = require('./jobs');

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
    : Array.isArray(raw)
      ? raw.map((x) => String(x).trim().toLowerCase()).filter(Boolean)
      : ['md'];
}

async function loadCv(args = {}) {
  if (args.cvData) return args.cvData;
  if (!args.cv) throw new Error('CV is required. Use --cv <cv.json> or provide cvData.');
  return loadCvJson(args.cv);
}

async function loadJobText(args = {}) {
  if (typeof args.jobText === 'string') return args.jobText;
  if (!args.job) throw new Error('Job source is required. Use --job <source> or provide jobText.');
  return loadTextSource(args.job);
}

async function tailorSingle(args, storage) {
  const cv = await loadCv(args);
  const jobText = await loadJobText(args);

  const normalizedCv = normalizeCv(cv);
  const jobReqs = parseJobOffer(jobText);
  const factBank = buildFactBank(normalizedCv);
  const score = scoreCv(normalizedCv, jobReqs);

  const candidate = tailorCv(normalizedCv, jobReqs, factBank, pickTone(args.tone));

  let decisions = {};
  if (args.reviewPath) {
    const raw = await fs.readFile(path.resolve(args.reviewPath), 'utf8');
    decisions = JSON.parse(raw);
  }
  if (args.review && typeof args.review === 'object') {
    decisions = args.review;
  }

  const finalCv = applyReviewSelections(normalizedCv, candidate, decisions);
  const changes = diffChanges(normalizedCv, candidate);
  const quality = computeQualityChecks(finalCv, factBank, jobReqs, score);

  const markdown = toMarkdown(finalCv, score, quality);
  const persisted = await storage.saveTailorArtifacts({
    jobTitleHint: jobReqs.domainTerms[0] || 'job',
    markdown,
    finalCv,
    analysis: { score, quality, changes, jobReqs },
    formats: pickFormats(args.formats),
  });

  return {
    action: 'tailor',
    score,
    quality,
    exports: persisted.exports,
    versionFolder: persisted.versionLocation,
  };
}

function rankingForJob(cv, jobDescription) {
  const normalizedCv = normalizeCv(cv);
  const jobReqs = parseJobOffer(jobDescription || '');
  return scoreCv(normalizedCv, jobReqs).totalScore;
}

async function commandDiscover(args, storage) {
  if (!args.source) throw new Error('discover requires --source <url|file>');
  const inbox = await storage.loadInbox();
  const discovered = await discoverFromSource(args.source);
  const merged = mergeDiscoveredJobs(inbox.jobs, discovered);
  await storage.saveInbox(merged.jobs);

  return {
    action: 'discover',
    inbox: inbox.location,
    discovered: discovered.length,
    added: merged.added,
    updated: merged.updated,
  };
}

async function commandInbox(args, storage) {
  const inbox = await storage.loadInbox();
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

async function commandShortlist(args, storage) {
  const inbox = await storage.loadInbox();
  let ids = parseIdList(args.ids);

  if (!ids.length && args.top) {
    const cv = await loadCv(args);
    const ranked = inbox.jobs
      .filter((j) => j.status !== 'applied' && j.status !== 'rejected')
      .map((j) => ({ ...j, matchScore: rankingForJob(cv, j.description) }))
      .sort((a, b) => b.matchScore - a.matchScore);
    ids = ranked.slice(0, Number(args.top)).map((j) => j.id);
  }

  if (!ids.length) throw new Error('shortlist requires --ids or --top with CV');

  const result = updateJobs(inbox.jobs, ids, (job) => appendLog({ ...job, status: 'shortlisted' }, 'shortlisted', { reason: 'user selection' }));
  await storage.saveInbox(result.jobs);

  return {
    action: 'shortlist',
    shortlisted: result.changed,
  };
}

async function commandBatchTailor(args, storage) {
  const cv = await loadCv(args);
  const inbox = await storage.loadInbox();
  const tone = pickTone(args.tone);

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
    const persisted = await storage.saveTailorArtifacts({
      jobTitleHint: `${job.company}-${job.title}`,
      markdown,
      finalCv,
      analysis: { score, quality, job },
      formats: pickFormats(args.formats),
    });

    outputs.push({
      jobId: job.id,
      title: job.title,
      company: job.company,
      score: score.totalScore,
      gaps: score.gaps,
      folder: persisted.versionLocation,
      exports: persisted.exports,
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

  await storage.saveInbox(updated.jobs);

  return {
    action: 'batch-tailor',
    count: outputs.length,
    outputs: outputs.sort((a, b) => b.score - a.score),
  };
}

async function commandTrack(args, storage) {
  const ids = parseIdList(args.ids || args.id);
  if (!ids.length) throw new Error('track requires --id or --ids');

  if (args.status && !VALID_STATUSES.has(args.status)) {
    throw new Error(`Invalid status. Use one of: ${[...VALID_STATUSES].join(', ')}`);
  }

  const inbox = await storage.loadInbox();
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

  await storage.saveInbox(updated.jobs);

  return {
    action: 'track',
    updated: updated.changed,
  };
}

async function commandApply(args, storage) {
  const ids = parseIdList(args.ids || args.id);
  if (!ids.length) throw new Error('apply requires --id or --ids');

  if (args.confirm !== 'YES_APPLY') {
    throw new Error('apply requires explicit confirmation: --confirm YES_APPLY');
  }

  const inbox = await storage.loadInbox();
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

  await storage.saveInbox(updated.jobs);

  return {
    action: 'apply',
    applied: updated.changed,
    message: 'Applications marked as applied with manual confirmation. No auto-submit was performed.',
  };
}

async function executeCommand(command, args, storage) {
  if (command === 'tailor') return tailorSingle(args, storage);
  if (command === 'discover') return commandDiscover(args, storage);
  if (command === 'inbox') return commandInbox(args, storage);
  if (command === 'shortlist') return commandShortlist(args, storage);
  if (command === 'batch-tailor') return commandBatchTailor(args, storage);
  if (command === 'track') return commandTrack(args, storage);
  if (command === 'apply') return commandApply(args, storage);
  throw new Error(`Unknown command: ${command}`);
}

module.exports = {
  executeCommand,
  pickTone,
  pickFormats,
  parseIdList,
};
