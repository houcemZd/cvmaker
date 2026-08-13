const STOPWORDS = new Set([
  'the','and','for','you','with','that','this','from','your','have','will','are','our','job','role','work','team','who','all','any','can','not','but','has','had','was','were','into','their','they','them','its','about','using','use','able','such','within','more','than','or','as','at','to','of','in','on','be','is','an','a','by','we','it'
]);

function stripHtml(input) {
  return input
    .replace(/<script\b[^>]*>[\s\S]*?<\/script[\s\S]*?>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style[\s\S]*?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalize(text) {
  return text.toLowerCase().replace(/[^a-z0-9+#.\s-]/g, ' ');
}

function tokenize(text) {
  return normalize(text)
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function unique(arr) {
  return [...new Set(arr)];
}

function topTerms(text, limit = 20) {
  const counts = new Map();
  for (const token of tokenize(text)) {
    counts.set(token, (counts.get(token) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([term]) => term);
}

module.exports = {
  stripHtml,
  tokenize,
  unique,
  topTerms,
  normalize,
};
