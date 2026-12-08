/* Shared scoring logic: the browser and checker execute this same file. */
(function (root) {
  'use strict';
  function score(config, answers) {
    if (!Array.isArray(answers) || answers.length !== config.questions.length) throw new Error('请完成全部题目');
    const sums = {}, counts = {};
    config.dimensions.forEach(d => { sums[d.id] = 0; counts[d.id] = 0; });
    answers.forEach((a, i) => {
      const q = config.questions[i];
      if (!Number.isInteger(a) || !q.options[a]) throw new Error('请完成全部题目');
      Object.entries(q.options[a].weights).forEach(([id, value]) => { sums[id] += value; counts[id]++; });
    });
    const values = Object.fromEntries(config.dimensions.map(d => [d.id, counts[d.id] ? sums[d.id] / counts[d.id] : 50]));
    const ranked = config.results.map(result => ({
      id: result.id,
      distance: config.dimensions.reduce((sum, d) => sum + (values[d.id] - result.profile[d.id]) ** 2, 0) / config.dimensions.length
    })).sort((a, b) => a.distance - b.distance || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { resultId: ranked[0].id, values, ranked, tied: Math.abs(ranked[0].distance - ranked[1].distance) < 1e-9 };
  }
  function shuffle(values) {
    const copy = values.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
  const api = { score, shuffle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QuizEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
