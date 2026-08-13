const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { stripHtml } = require('./text');

const VALID_STATUSES = new Set(['new', 'shortlisted', 'tailored', 'applied', 'rejected']);

function nowIso() {
  return new Date().toISOString();
}

function toId(input) {
  return crypto.createHash('sha1').update(input).digest('hex').slice(0, 12);
}

function normalizeOffer(offer = {}, source = 'manual') {
  const title = String(offer.title || offer.role || 'Untitled role').trim();
  const company = String(offer.company || offer.org || 'Unknown company').trim();
  const location = String(offer.location || 'Unspecified').trim();
  const link = String(offer.link || offer.url || '').trim();
  const description = String(offer.description || offer.summary || '').trim();
  const seniority = String(offer.seniority || inferSeniority(`${title} ${description}`) || 'unspecified').trim().toLowerCase();
  const remote = typeof offer.remote === 'boolean'
    ? offer.remote
    : /\bremote\b/i.test(`${title} ${location} ${description}`);

  const applyMethod = link ? 'external-link' : 'manual';
  const dedupeKey = `${title.toLowerCase()}|${company.toLowerCase()}|${link.toLowerCase()}`;
  const id = offer.id || toId(dedupeKey);

  return {
    id,
    title,
    company,
    location,
    link,
    description,
    applyMethod,
    source,
    seniority,
    remote,
    status: VALID_STATUSES.has(offer.status) ? offer.status : 'new',
    notes: Array.isArray(offer.notes) ? offer.notes : [],
    reminders: Array.isArray(offer.reminders) ? offer.reminders : [],
    logs: Array.isArray(offer.logs) ? offer.logs : [],
    discoveredAt: offer.discoveredAt || nowIso(),
    updatedAt: nowIso(),
  };
}

function inferSeniority(text) {
  const low = String(text || '').toLowerCase();
  if (/\b(intern|internship)\b/.test(low)) return 'intern';
  if (/\b(junior|entry)\b/.test(low)) return 'junior';
  if (/\b(mid|intermediate)\b/.test(low)) return 'mid';
  if (/\b(senior|lead|staff|principal)\b/.test(low)) return 'senior';
  return '';
}

function parseRssItems(xml) {
  const items = [];
  const matches = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  for (const itemXml of matches) {
    const readTag = (tag) => {
      const match = itemXml.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      return match ? stripHtml(match[1]).trim() : '';
    };
    items.push({
      title: readTag('title'),
      link: readTag('link'),
      description: readTag('description') || readTag('content:encoded'),
      company: readTag('author') || 'Unknown company',
      location: 'Unspecified',
    });
  }
  return items;
}

function parseHtmlAsSingleOffer(html, sourceUrl = '') {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripHtml(titleMatch[1]).trim() : 'Untitled role';
  const desc = stripHtml(html).slice(0, 3000);
  return [{
    title,
    company: 'Unknown company',
    location: 'Unspecified',
    link: sourceUrl,
    description: desc,
  }];
}

async function discoverFromSource(source) {
  if (!source) throw new Error('A source is required.');

  if (/^https?:\/\//i.test(source)) {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`Cannot fetch source URL: ${response.status}`);
    const body = await response.text();
    if (/<rss|<feed|<item/i.test(body)) {
      return parseRssItems(body).map((o) => normalizeOffer(o, source));
    }
    return parseHtmlAsSingleOffer(body, source).map((o) => normalizeOffer(o, source));
  }

  const resolved = path.resolve(source);
  const ext = path.extname(resolved).toLowerCase();
  const raw = await fs.readFile(resolved, 'utf8');

  if (ext === '.json') {
    const parsed = JSON.parse(raw);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    return arr.map((o) => normalizeOffer(o, resolved));
  }

  if (ext === '.txt') {
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const offers = [];
    for (const line of lines) {
      if (/^https?:\/\//i.test(line)) {
        const found = await discoverFromSource(line);
        offers.push(...found);
      } else {
        offers.push(normalizeOffer({ title: line, description: line }, resolved));
      }
    }
    return offers;
  }

  return [normalizeOffer({ title: path.basename(resolved), description: raw }, resolved)];
}

async function loadInbox(filePath) {
  const resolved = path.resolve(filePath || 'data/jobs-inbox.json');
  try {
    const raw = await fs.readFile(resolved, 'utf8');
    const parsed = JSON.parse(raw);
    const jobs = Array.isArray(parsed.jobs) ? parsed.jobs : [];
    return { path: resolved, jobs };
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { path: resolved, jobs: [] };
    }
    throw error;
  }
}

async function saveInbox(inbox) {
  await fs.mkdir(path.dirname(inbox.path), { recursive: true });
  await fs.writeFile(inbox.path, JSON.stringify({ jobs: inbox.jobs }, null, 2), 'utf8');
}

function mergeDiscoveredJobs(existing, discovered) {
  const byId = new Map(existing.map((job) => [job.id, job]));
  let added = 0;
  let updated = 0;

  for (const job of discovered) {
    if (!byId.has(job.id)) {
      byId.set(job.id, job);
      added += 1;
      continue;
    }

    const previous = byId.get(job.id);
    byId.set(job.id, {
      ...previous,
      ...job,
      status: previous.status || 'new',
      notes: previous.notes || [],
      reminders: previous.reminders || [],
      logs: previous.logs || [],
      discoveredAt: previous.discoveredAt || job.discoveredAt,
      updatedAt: nowIso(),
    });
    updated += 1;
  }

  return {
    jobs: [...byId.values()],
    added,
    updated,
  };
}

function applyFilters(jobs, filters = {}) {
  const keywords = String(filters.keywords || '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

  return jobs.filter((job) => {
    if (filters.status && job.status !== filters.status) return false;
    if (filters.location && !job.location.toLowerCase().includes(String(filters.location).toLowerCase())) return false;
    if (filters.remote === 'true' && !job.remote) return false;
    if (filters.remote === 'false' && job.remote) return false;
    if (filters.seniority && job.seniority !== String(filters.seniority).toLowerCase()) return false;
    if (keywords.length) {
      const text = `${job.title} ${job.company} ${job.description}`.toLowerCase();
      if (!keywords.every((kw) => text.includes(kw))) return false;
    }
    return true;
  });
}

function updateJobs(jobs, ids, updater) {
  const target = new Set(ids);
  const changed = [];

  const next = jobs.map((job) => {
    if (!target.has(job.id)) return job;
    const updated = updater(job);
    changed.push(updated.id);
    return { ...updated, updatedAt: nowIso() };
  });

  return { jobs: next, changed };
}

function appendLog(job, action, details = {}) {
  return {
    ...job,
    logs: [
      ...(job.logs || []),
      {
        action,
        details,
        at: nowIso(),
      },
    ],
  };
}

module.exports = {
  VALID_STATUSES,
  normalizeOffer,
  discoverFromSource,
  loadInbox,
  saveInbox,
  mergeDiscoveredJobs,
  applyFilters,
  updateJobs,
  appendLog,
};
