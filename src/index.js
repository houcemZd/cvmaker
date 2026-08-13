#!/usr/bin/env node
const { executeCommand } = require('./commands');
const { createStorage } = require('./storage');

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

function printUsage() {
  console.log([
    'Usage:',
    '  node src/index.js --cv <cv.json> --job <job.txt|job.pdf|url> [--tone concise|impact|ats] [--formats md,pdf,docx]',
    '  node src/index.js tailor --cv <cv.json> --job <source> [--review decisions.json]',
    '  node src/index.js discover --source <url|file>',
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

  if (command === 'tailor' && (!args.cv || !args.job)) {
    printUsage();
    process.exit(1);
  }

  const result = await executeCommand(command, {
    ...args,
    reviewPath: args.review && args.review !== true ? args.review : '',
  }, createStorage());
  console.log(JSON.stringify(result, null, 2));
}

run().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
