const { tokenize, unique, topTerms } = require('./text');

function normalizeCv(cv) {
  return {
    summary: cv.summary || '',
    skills: Array.isArray(cv.skills) ? cv.skills.map(String) : [],
    experience: Array.isArray(cv.experience) ? cv.experience : [],
    projects: Array.isArray(cv.projects) ? cv.projects : [],
    education: Array.isArray(cv.education) ? cv.education : [],
  };
}

function buildFactBank(normalizedCv) {
  const textBlocks = [
    normalizedCv.summary,
    normalizedCv.skills.join(' '),
    normalizedCv.experience.map((e) => [e.role, e.company, ...(e.bullets || [])].join(' ')).join(' '),
    normalizedCv.projects.map((p) => [p.name, p.description, ...(p.bullets || [])].join(' ')).join(' '),
    normalizedCv.education.map((e) => [e.degree, e.school, e.description].join(' ')).join(' '),
  ].join(' ');

  return new Set(unique(tokenize(textBlocks)));
}

function parseJobOffer(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const joined = lines.join(' ');

  const mustHave = [];
  const niceToHave = [];
  const responsibilities = [];

  for (const line of lines) {
    const low = line.toLowerCase();
    if (/must|required|minimum|need to|essential/.test(low)) {
      mustHave.push(...tokenize(line));
    }
    if (/preferred|nice to have|plus|bonus/.test(low)) {
      niceToHave.push(...tokenize(line));
    }
    if (/responsibil|you will|tasks|duties/.test(low) || /^[-*•]/.test(line)) {
      responsibilities.push(line.replace(/^[-*•]\s*/, ''));
    }
  }

  const domainTerms = topTerms(joined, 30);

  return {
    mustHave: unique(mustHave),
    niceToHave: unique(niceToHave),
    responsibilities: unique(responsibilities),
    domainTerms,
    fullText: joined,
  };
}

function scoreCv(normalizedCv, jobReqs) {
  const cvTokens = new Set(tokenize([
    normalizedCv.summary,
    normalizedCv.skills.join(' '),
    normalizedCv.experience.flatMap((e) => e.bullets || []).join(' '),
    normalizedCv.projects.flatMap((p) => p.bullets || []).join(' '),
  ].join(' ')));

  const mustMatches = jobReqs.mustHave.filter((term) => cvTokens.has(term));
  const niceMatches = jobReqs.niceToHave.filter((term) => cvTokens.has(term));
  const missingMust = jobReqs.mustHave.filter((term) => !cvTokens.has(term));

  const mustScore = jobReqs.mustHave.length
    ? mustMatches.length / jobReqs.mustHave.length
    : 1;
  const niceScore = jobReqs.niceToHave.length
    ? niceMatches.length / jobReqs.niceToHave.length
    : 1;

  const totalScore = Number((mustScore * 0.7 + niceScore * 0.3).toFixed(3));

  return {
    totalScore,
    mustScore,
    niceScore,
    strengths: unique([...mustMatches, ...niceMatches]).slice(0, 20),
    gaps: missingMust.slice(0, 20),
    atsCoverage: mustMatches.length,
    atsTotal: jobReqs.mustHave.length,
  };
}

module.exports = {
  normalizeCv,
  buildFactBank,
  parseJobOffer,
  scoreCv,
};
