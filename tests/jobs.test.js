const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
  normalizeOffer,
  mergeDiscoveredJobs,
  applyFilters,
  loadInbox,
  saveInbox,
  discoverFromSource,
  updateJobs,
} = require('../src/jobs');

test('normalizeOffer sets id and defaults', () => {
  const offer = normalizeOffer({ title: 'Node Dev', company: 'Acme', link: 'https://example.com/job' }, 'manual');
  assert.equal(offer.status, 'new');
  assert.equal(offer.applyMethod, 'external-link');
  assert.ok(offer.id);
});

test('mergeDiscoveredJobs deduplicates by id', () => {
  const one = normalizeOffer({ title: 'A', company: 'B', link: 'https://x.com' }, 's1');
  const two = normalizeOffer({ title: 'A', company: 'B', link: 'https://x.com' }, 's2');
  const merged = mergeDiscoveredJobs([one], [two]);
  assert.equal(merged.jobs.length, 1);
  assert.equal(merged.updated, 1);
});

test('applyFilters supports status and keyword filters', () => {
  const jobs = [
    normalizeOffer({ title: 'Senior Node.js Engineer', company: 'A', description: 'Node and JS role', status: 'new' }),
    normalizeOffer({ title: 'Designer', company: 'B', description: 'UI and UX', status: 'applied' }),
  ];
  const filtered = applyFilters(jobs, { status: 'new', keywords: 'node' });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].title.includes('Node.js'), true);
});

test('load/save inbox roundtrip', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cvmaker-'));
  const inboxPath = path.join(tmpDir, 'jobs.json');

  const inbox = await loadInbox(inboxPath);
  inbox.jobs.push(normalizeOffer({ title: 'Job A' }));
  await saveInbox(inbox);

  const reloaded = await loadInbox(inboxPath);
  assert.equal(reloaded.jobs.length, 1);
});

test('discoverFromSource loads json list', async () => {
  const offers = await discoverFromSource('/home/runner/work/cvmaker/cvmaker/examples/jobs.json');
  assert.ok(offers.length >= 2);
  assert.equal(offers[0].status, 'new');
});

test('updateJobs updates selected ids only', () => {
  const a = normalizeOffer({ title: 'A' });
  const b = normalizeOffer({ title: 'B' });
  const { jobs, changed } = updateJobs([a, b], [a.id], (job) => ({ ...job, status: 'shortlisted' }));
  assert.equal(changed.length, 1);
  assert.equal(jobs.find((j) => j.id === a.id).status, 'shortlisted');
  assert.equal(jobs.find((j) => j.id === b.id).status, 'new');
});
