const { executeCommand } = require('../src/commands');
const { createStorage } = require('../src/storage');

function json(res, status, payload) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(payload));
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) return JSON.parse(req.body);
  return {};
}

module.exports = async function handler(req, res) {
  if (req.method === 'GET') {
    return json(res, 200, {
      ok: true,
      service: 'cvmaker',
      message: 'Use POST with { command, args }',
    });
  }

  if (req.method !== 'POST') {
    return json(res, 405, { error: 'Method not allowed' });
  }

  try {
    const body = parseBody(req);
    const command = body.command || 'tailor';
    const args = body.args && typeof body.args === 'object' ? body.args : {};

    const result = await executeCommand(command, args, createStorage());
    return json(res, 200, result);
  } catch (error) {
    return json(res, 400, { error: error.message || 'Request failed' });
  }
};
