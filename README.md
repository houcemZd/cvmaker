# cvmaker

MVP CLI app that tailors a structured CV to a specific job offer while preserving factual accuracy.

## What it does

- Parses base CV from structured JSON.
- Parses job offer from text file, URL, or PDF.
- Extracts must-have / nice-to-have terms and responsibilities.
- Scores CV-job alignment and detects strengths/gaps.
- Tailors CV by reordering skills/experience/project bullets and applying tone presets.
- Preserves truth by only emphasizing/rephrasing existing CV facts.
- Produces before/after change summary and optional accept/reject controls.
- Saves per-job version outputs.
- Exports Markdown by default; optionally attempts PDF/DOCX export via `pandoc` if available.

## Input format

Use a JSON CV with these sections:

- `summary` (string)
- `skills` (string[])
- `experience` ({ role, company, bullets[] }[])
- `projects` ({ name, description, bullets[] }[])
- `education` ({ degree, school, description? }[])

See `/home/runner/work/cvmaker/cvmaker/examples/cv.json`.

## Usage

```bash
cd /home/runner/work/cvmaker/cvmaker
npm start -- --cv examples/cv.json --job examples/job.txt --tone ats --formats md,pdf,docx
```

Optional review decision file:

```json
{
  "summary": true,
  "skills": true,
  "experience": false,
  "projects": true
}
```

Run with:

```bash
npm start -- --cv examples/cv.json --job examples/job.txt --review path/to/decisions.json
```

## Output

Creates a folder under `/home/runner/work/cvmaker/cvmaker/versions`:

- `tailored-cv.md`
- `tailored-cv.json`
- `analysis.json`
- `tailored-cv.pdf` (if `pandoc` installed and requested)
- `tailored-cv.docx` (if `pandoc` installed and requested)

## Quality and safety checks

- Flags potentially unsupported terms introduced in output.
- Computes ATS must-have coverage.
- Computes readability proxy (average words per sentence).
