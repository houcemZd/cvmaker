const fs = require('node:fs/promises');
const path = require('node:path');

const { exportFiles, createVersionFolder } = require('./output');

function slugify(input) {
  return String(input || 'job')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'job';
}

async function readJsonFile(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function createLocalStorage(options = {}) {
  const inboxPath = path.resolve(options.inboxPath || process.env.CVMAKER_INBOX_PATH || 'data/jobs-inbox.json');
  const versionsDir = path.resolve(options.versionsDir || process.env.CVMAKER_VERSIONS_DIR || 'versions');

  return {
    mode: 'local',
    async loadInbox() {
      const parsed = await readJsonFile(inboxPath);
      return {
        location: inboxPath,
        jobs: Array.isArray(parsed?.jobs) ? parsed.jobs : [],
      };
    },
    async saveInbox(jobs) {
      await fs.mkdir(path.dirname(inboxPath), { recursive: true });
      await fs.writeFile(inboxPath, JSON.stringify({ jobs }, null, 2), 'utf8');
      return inboxPath;
    },
    async saveTailorArtifacts({ jobTitleHint, markdown, finalCv, analysis, formats }) {
      const folder = createVersionFolder(versionsDir, jobTitleHint);
      const exported = await exportFiles(folder, markdown, formats);
      await fs.writeFile(path.join(folder, 'tailored-cv.json'), JSON.stringify(finalCv, null, 2), 'utf8');
      await fs.writeFile(path.join(folder, 'analysis.json'), JSON.stringify(analysis, null, 2), 'utf8');
      return {
        versionLocation: folder,
        exports: exported,
      };
    },
  };
}

function createKvStorage(options = {}) {
  const baseUrl = (options.kvUrl || process.env.KV_REST_API_URL || '').replace(/\/$/, '');
  const token = options.kvToken || process.env.KV_REST_API_TOKEN || '';
  const keyPrefix = options.keyPrefix || process.env.CVMAKER_KV_PREFIX || 'cvmaker';

  if (!baseUrl || !token) {
    throw new Error('KV storage requires KV_REST_API_URL and KV_REST_API_TOKEN.');
  }

  async function kvGet(key) {
    const response = await fetch(`${baseUrl}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: 'Bearer ' + token },
    });
    if (!response.ok) {
      throw new Error(`KV get failed (${response.status})`);
    }
    const payload = await response.json();
    return payload?.result ?? null;
  }

  async function kvSet(key, value) {
    const response = await fetch(`${baseUrl}/set/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([value]),
    });
    if (!response.ok) {
      throw new Error(`KV set failed (${response.status})`);
    }
  }

  return {
    mode: 'kv',
    async loadInbox() {
      const key = `${keyPrefix}:inbox`;
      const raw = await kvGet(key);
      const parsed = raw ? JSON.parse(raw) : { jobs: [] };
      return {
        location: `kv://${key}`,
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      };
    },
    async saveInbox(jobs) {
      const key = `${keyPrefix}:inbox`;
      await kvSet(key, JSON.stringify({ jobs }));
      return `kv://${key}`;
    },
    async saveTailorArtifacts({ jobTitleHint, markdown, finalCv, analysis, formats }) {
      const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${slugify(jobTitleHint)}`;
      const key = `${keyPrefix}:versions:${id}`;
      await kvSet(key, JSON.stringify({
        id,
        createdAt: new Date().toISOString(),
        markdown,
        tailoredCv: finalCv,
        analysis,
      }));

      const exports = {
        markdown: `kv://${key}#markdown`,
        json: `kv://${key}#tailoredCv`,
        analysis: `kv://${key}#analysis`,
      };
      if (formats.includes('pdf')) exports.pdf = 'skipped on KV storage mode';
      if (formats.includes('docx')) exports.docx = 'skipped on KV storage mode';

      return {
        versionLocation: `kv://${key}`,
        exports,
      };
    },
  };
}

function createStorage(options = {}) {
  const mode = options.mode || process.env.CVMAKER_STORAGE_MODE || (process.env.VERCEL ? 'kv' : 'local');
  if (mode === 'kv') return createKvStorage(options);
  return createLocalStorage(options);
}

module.exports = {
  createStorage,
  createLocalStorage,
  createKvStorage,
};
