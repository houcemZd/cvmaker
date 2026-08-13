const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { stripHtml } = require('./text');

const execFileAsync = promisify(execFile);

function isUrl(value) {
  return /^https?:\/\//i.test(value || '');
}

async function readFileUtf8(filePath) {
  return fs.readFile(filePath, 'utf8');
}

async function extractPdfText(filePath) {
  try {
    const { stdout } = await execFileAsync('pdftotext', ['-layout', filePath, '-']);
    if (stdout.trim()) return stdout;
  } catch (_) {
    // fall through
  }
  const { stdout } = await execFileAsync('strings', [filePath]);
  return stdout;
}

async function loadTextSource(source) {
  if (!source) throw new Error('Job source is required.');

  if (isUrl(source)) {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`Cannot fetch URL: ${response.status}`);
    const html = await response.text();
    return stripHtml(html);
  }

  const resolved = path.resolve(source);
  const ext = path.extname(resolved).toLowerCase();

  if (ext === '.pdf') {
    return extractPdfText(resolved);
  }

  return readFileUtf8(resolved);
}

async function loadCvJson(filePath) {
  const raw = await readFileUtf8(path.resolve(filePath));
  const parsed = JSON.parse(raw);

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('CV JSON must be an object.');
  }

  return parsed;
}

module.exports = {
  loadTextSource,
  loadCvJson,
};
