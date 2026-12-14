"""Python and server.js must give the same score. Cases are random mixes of the things scoring looks at."""
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app.scoring import score_candidate  # noqa: E402

NODE = r"""
const fs = require('fs'), src = fs.readFileSync(process.argv[1], 'utf8').replace(/\r\n/g, '\n');
const part = (from, to) => src.slice(src.indexOf(from), src.indexOf(to));
const code = 'const norm = (s) => String(s || "").toLowerCase();\n' + part('function splitList(v)', 'const DEFAULT_JOURNEY');
const score = new Function(code + 'return scoreCandidate')();
let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
const pick = (list) => list[rnd(list.length)];
const some = (list, max) => Array.from({ length: rnd(max + 1) }, () => pick(list));
const words = ['python', 'SQL', 'java', 'C++', 'c#', 'node.js', 'excel', 'sales', 'remote', 'pune', 'Hyderabad', 'TCS', 'infosys', 'freelancer', 'NISM Series VIII', 'nism 8', 'NISM-Series-I', 'CFA', '3 years', '12+ yrs', 'mutable', 'immutable', 'stop loss', 'trigger price'];
const sentence = () => some(words, 9).join(pick([' ', ', ', '. ', '\n']));
const cases = [];
for (let i = 0; i < 600; i++) {
  const questions = some(['What is a list?', 'Explain a join', 'Why us?'], 3);
  const form = {
    mustHave: some(words, 4).join(', '), niceToHave: some(words, 3).join(','), minYears: pick(['', '0', '2', '3.5', 'two']),
    maxYears: pick(['', '3', '5']), locations: some(['Pune', 'Hyderabad', 'Delhi'], 2).join(', '), workMode: pick(['', 'remote', 'onsite']),
    preferredCompanies: some(['TCS', 'Infosys', 'Wipro'], 3).join(', '), excludeTerms: pick(['', 'freelancer', 'sales, java']),
    hardRequirements: pick(['', 'CFA', 'NISM Series VIII | NISM Series I', 'python\nsql']), knowledgeMin: pick(['', '50', '100']),
    scoreWeights: pick(['', 'must 40, knowledge 10', 'resume=0; location: 20']), screeningQuestion: questions.join('\n'),
    screeningRubric: pick(['', 'mutable|changeable; immutable', 'stop loss; trigger|trigger price\n\nmutable']),
  };
  const c = {
    title: pick(['', 'Developer', 'Sales lead']), headline: pick(['', 'freelancer']), skills: some(words, 5), text: sentence(), location: pick(['', 'Pune', 'remote']),
    resumeText: pick(['', sentence(), (sentence() + ' ').repeat(20)]), years: pick([0, 0, 1, 2.5, 4, 9]), verdict: pick(['', '', 'fit', 'not-fit', 'maybe']),
    resume: pick([null, { name: 'a.pdf' }]), resumeUrl: pick(['', '', 'https://x']),
    screening: pick([undefined, questions.map((q) => ({ q, a: sentence() }))]),
  };
  cases.push({ form, c, expected: score({ form }, c) });
}
process.stdout.write(JSON.stringify(cases));
"""


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node to compare with server.js")
def test_same_scores_as_server_js():
    out = subprocess.run(["node", "-e", NODE, str(ROOT / "server.js")], capture_output=True, check=True, encoding="utf-8").stdout
    cases = json.loads(out)
    assert len(cases) == 600
    assert len({case["expected"]["score"] for case in cases}) > 30  # the cases really vary
    for case in cases:
        assert score_candidate(case["form"], case["c"]) == case["expected"], case
