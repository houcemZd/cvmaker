const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const handler = require('../api/index');

function createRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value;
    },
    end(payload) {
      this.body = payload;
    },
  };
}

test('api GET returns service metadata', async () => {
  const req = { method: 'GET', body: null };
  const res = createRes();

  await handler(req, res);
  const body = JSON.parse(res.body);

  assert.equal(res.statusCode, 200);
  assert.equal(body.ok, true);
});

test('api POST tailor works with inline data', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cvmaker-api-'));
  process.env.CVMAKER_STORAGE_MODE = 'local';
  process.env.CVMAKER_VERSIONS_DIR = path.join(tmpDir, 'versions');
  process.env.CVMAKER_INBOX_PATH = path.join(tmpDir, 'jobs-inbox.json');

  const req = {
    method: 'POST',
    body: {
      command: 'tailor',
      args: {
        cvData: {
          summary: 'Node developer',
          skills: ['Node.js', 'JavaScript'],
          experience: [{ role: 'Dev', company: 'A', bullets: ['Built APIs'] }],
          projects: [],
          education: [],
        },
        jobText: 'Required: Node.js JavaScript\nResponsibilities: build APIs',
        formats: 'md',
      },
    },
  };

  const res = createRes();
  await handler(req, res);

  const body = JSON.parse(res.body);
  assert.equal(res.statusCode, 200);
  assert.equal(body.action, 'tailor');
  assert.ok(typeof body.versionFolder === 'string');
});

test('api POST discover/inbox persist via configured storage', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cvmaker-api-'));
  process.env.CVMAKER_STORAGE_MODE = 'local';
  process.env.CVMAKER_VERSIONS_DIR = path.join(tmpDir, 'versions');
  process.env.CVMAKER_INBOX_PATH = path.join(tmpDir, 'jobs-inbox.json');

  const discoverReq = {
    method: 'POST',
    body: {
      command: 'discover',
      args: {
        source: '/home/runner/work/cvmaker/cvmaker/examples/jobs.json',
      },
    },
  };
  const discoverRes = createRes();
  await handler(discoverReq, discoverRes);
  assert.equal(discoverRes.statusCode, 200);

  const inboxReq = {
    method: 'POST',
    body: {
      command: 'inbox',
      args: {
        limit: 5,
      },
    },
  };
  const inboxRes = createRes();
  await handler(inboxReq, inboxRes);

  const body = JSON.parse(inboxRes.body);
  assert.equal(inboxRes.statusCode, 200);
  assert.ok(body.total >= 1);
});
