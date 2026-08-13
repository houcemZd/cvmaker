const { tokenize, unique } = require('./text');

function rankByRelevance(items, terms, textAccessor) {
  const termSet = new Set(terms);
  return [...items]
    .map((item) => {
      const tokens = tokenize(textAccessor(item));
      const score = tokens.reduce((sum, t) => sum + (termSet.has(t) ? 1 : 0), 0);
      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}

function sentenceCase(text) {
  if (!text) return '';
  const trimmed = text.trim();
  return trimmed[0].toUpperCase() + trimmed.slice(1);
}

function applyTone(text, tone) {
  if (!text) return text;
  if (tone === 'concise') {
    return text
      .replace(/\b(very|really|highly)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (tone === 'impact') {
    return sentenceCase(text).replace(/\bresponsible for\b/gi, 'drove');
  }
  if (tone === 'ats') {
    return text.replace(/\bteam player\b/gi, 'collaborative engineer');
  }
  return text;
}

function safeSummary(summary, rankedTerms, factBank, tone) {
  const keptTerms = rankedTerms.filter((t) => factBank.has(t)).slice(0, 5);
  const keywords = keptTerms.length ? ` Core strengths: ${keptTerms.join(', ')}.` : '';
  return applyTone(`${summary.trim()}${keywords}`.trim(), tone);
}

function tailorCv(normalizedCv, jobReqs, factBank, tone = 'concise') {
  const rankTerms = unique([...jobReqs.mustHave, ...jobReqs.niceToHave, ...jobReqs.domainTerms]);

  const tailored = {
    ...normalizedCv,
    summary: safeSummary(normalizedCv.summary, rankTerms, factBank, tone),
    skills: rankByRelevance(normalizedCv.skills, rankTerms, (x) => x),
    experience: rankByRelevance(normalizedCv.experience, rankTerms, (e) => [e.role, e.company, ...(e.bullets || [])].join(' '))
      .map((exp) => ({
        ...exp,
        bullets: rankByRelevance(exp.bullets || [], rankTerms, (b) => b)
          .map((bullet) => applyTone(bullet, tone)),
      })),
    projects: rankByRelevance(normalizedCv.projects, rankTerms, (p) => [p.name, p.description, ...(p.bullets || [])].join(' '))
      .map((project) => ({
        ...project,
        description: applyTone(project.description || '', tone),
        bullets: rankByRelevance(project.bullets || [], rankTerms, (b) => b)
          .map((bullet) => applyTone(bullet, tone)),
      })),
  };

  return tailored;
}

function diffChanges(before, after) {
  return {
    summary: { before: before.summary, after: after.summary },
    skills: { before: before.skills, after: after.skills },
    experienceOrder: {
      before: before.experience.map((x) => `${x.role || ''} @ ${x.company || ''}`),
      after: after.experience.map((x) => `${x.role || ''} @ ${x.company || ''}`),
    },
    projectOrder: {
      before: before.projects.map((x) => x.name || ''),
      after: after.projects.map((x) => x.name || ''),
    },
  };
}

function applyReviewSelections(before, after, decisions = {}) {
  return {
    ...after,
    summary: decisions.summary === false ? before.summary : after.summary,
    skills: decisions.skills === false ? before.skills : after.skills,
    experience: decisions.experience === false ? before.experience : after.experience,
    projects: decisions.projects === false ? before.projects : after.projects,
  };
}

module.exports = {
  tailorCv,
  diffChanges,
  applyReviewSelections,
};
