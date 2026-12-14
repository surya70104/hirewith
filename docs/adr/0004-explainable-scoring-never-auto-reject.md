# 0004: Explainable keyword scoring that ranks and never auto-rejects

- Status: Accepted
- Date: 2026-12-03

## Context
Hiring managers must trust the ranking and candidates must be treated fairly. Opaque AI scores can't be audited.

## Decision
Seven weighted parts out of 100 (must-haves, knowledge, domain, experience, nice-to-haves, location, resume). Every adjustment adds a human-readable reason. Hard requirements missing → cap 30; deal-breakers −40; recruiter verdict last (fit +10, not a fit −40). Scores rank; people move stages only by a human decision (or an explicit auto-advance threshold set by the company).

## Consequences
Easy to explain ("must-have 4/5, knowledge 2/5 below the bar"). Keyword matching misses synonyms: fix with alternatives (`a | b`) in the form, not code.

## Alternatives considered
LLM scoring: richer, but non-deterministic and harder to audit; may be added as an advisory brief (agents already write briefs), not as the score.
