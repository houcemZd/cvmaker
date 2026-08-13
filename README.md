# cvmaker

CLI app that tailors a structured CV to job offers and tracks multi-job applications.

## Vercel deployment

This app is deployable on Vercel via `/home/runner/work/cvmaker/cvmaker/api/index.js`.

### Runtime and endpoints

- Runtime: `nodejs20.x` from `/home/runner/work/cvmaker/cvmaker/vercel.json`
- Health: `GET /api`
- API: `POST /api` with JSON body `{ "command": "...", "args": { ... } }`

### Durable storage on Vercel

Vercel's function filesystem is ephemeral. For durable state, configure Vercel KV REST:

- `CVMAKER_STORAGE_MODE=kv`
- `KV_REST_API_URL=<vercel-kv-rest-url>`
- `KV_REST_API_TOKEN=<vercel-kv-rest-token>`
- Optional: `CVMAKER_KV_PREFIX=cvmaker`

Local development still uses filesystem paths by default.

## Features

- Tailor one CV to one job source (text, URL, PDF).
- Discover jobs from URL/RSS/JSON/TXT sources.
- Normalize and deduplicate jobs into a local inbox.
- Filter inbox by status, keywords, location, remote, seniority.
- Shortlist many jobs manually (`--ids`) or automatically (`--top` by CV match).
- Batch tailor CV outputs for shortlisted/selected jobs.
- Track application status, notes, reminders, and audit logs.
- Safe apply flow: explicit confirmation required, no auto-submit.

## Input format

Use CV JSON sections:

- `summary` (string)
- `skills` (string[])
- `experience` ({ role, company, bullets[] }[])
- `projects` ({ name, description, bullets[] }[])
- `education` ({ degree, school, description? }[])

Examples:

- `/home/runner/work/cvmaker/cvmaker/examples/cv.json`
- `/home/runner/work/cvmaker/cvmaker/examples/job.txt`
- `/home/runner/work/cvmaker/cvmaker/examples/jobs.json`

## Commands

```bash
cd /home/runner/work/cvmaker/cvmaker
```

### Single-job tailoring

```bash
npm start -- --cv examples/cv.json --job examples/job.txt --tone ats --formats md,pdf,docx
```

### HTTP API usage

```bash
curl -X POST http://localhost:3000/api \
  -H "content-type: application/json" \
  -d '{
    "command": "tailor",
    "args": {
      "cvData": {
        "summary": "Node.js developer",
        "skills": ["Node.js", "JavaScript"],
        "experience": [],
        "projects": [],
        "education": []
      },
      "jobText": "Required: Node.js JavaScript",
      "formats": "md"
    }
  }'
```

### Discover jobs into inbox

```bash
npm start -- discover --source examples/jobs.json
```

### List/filter inbox

```bash
npm start -- inbox --status new --keywords node,javascript --remote true
```

### Shortlist many jobs

```bash
npm start -- shortlist --ids <id1,id2>
npm start -- shortlist --top 3 --cv examples/cv.json
```

### Batch tailor selected jobs

```bash
npm start -- batch-tailor --cv examples/cv.json --formats md
```

### Track updates (status/notes/reminders)

```bash
npm start -- track --id <jobId> --status tailored --note "ready to apply" --reminder 2026-09-01
```

### Apply with explicit confirmation

```bash
npm start -- apply --id <jobId> --confirm YES_APPLY --note "submitted manually"
```

## Storage and output

- Inbox file: `/home/runner/work/cvmaker/cvmaker/data/jobs-inbox.json`
- Tailored outputs: `/home/runner/work/cvmaker/cvmaker/versions/<timestamp-job>/`
- In KV mode, inbox and tailored outputs are stored as `kv://<prefix>:...` records.

Each tailored folder includes:

- `tailored-cv.md`
- `tailored-cv.json`
- `analysis.json`
- Optional `tailored-cv.pdf` and `tailored-cv.docx` when `pandoc` is available.

## Quality and safety

- Fact-preserving tailoring from CV source content.
- ATS coverage and readability indicators.
- Unsupported-term detection.
- Application logs for auditability.
- Manual confirmation gate before marking applied.
