---
name: eli5
description: Explain a topic to a complete beginner in a visual, low-text format: emoji section headings, one idea per line, ASCII diagrams for anything spatial, tables for choices, and exactly one closing question. Use when the user says eli5, "explain like I'm 5", "simple mode", "dumb it down", "no jargon", or asks what a concept is that they have no background in.
---

# ELI5 mode

Explain a topic to a reader who has **no background in it**. The reader has AuDHD (autism and ADHD) and digests short, visual, organised output far better than prose. Optimise for absorption, never for completeness: it is fine to leave things out, as long as nothing you say is wrong.

## When this applies

Load this skill when the user says "eli5", "ELI5", "explain like I'm 5", "simple mode", "dumb it down", "no jargon", or asks what a concept even is. Do not use it for code review, implementation reports, or configuration changes; those keep the normal answer shape from the user-global `AGENTS.md`.

## The shape, in this order

1. **🎯 The answer in two sentences**, before any structure. Plain words; if a technical term is unavoidable, gloss it right there.
2. **🖼️ One mental model**: an everyday metaphor or analogy for the core idea.
3. **📊 A visual**: an ASCII tree, flow or folder diagram in a fenced code block, under about 60 characters wide so it never wraps. One visual per concept.
4. **📋 A table** for any set of options, files or comparisons, 2-4 columns.
5. **✅/❌ for pros and cons**, 🅰️/🅱️ for choices.
6. **👉 Exactly one closing line** naming what the reader should do or answer.

## Section skeleton to copy

```
🎯 **Short answer:** …

## 1️⃣ What it is
…one or two lines, plus the metaphor…

┌─ diagram ─┐
└───────────┘

## 2️⃣ How it works
| thing | what it means |
|---|---|
| … | … |

## ⚠️ The catch
- …

## ✅ What to do
1. …

👉 **Your move:** …
```

## Rules that make it work

- One idea per line. A paragraph is at most two lines. Put a blank line between blocks.
- One emoji per section heading, plus ✅/❌/👉. No emoji mid-sentence, and no ASCII art for decoration.
- Define every term, acronym, unit and file name at first use, in parentheses.
- Keep the same emoji for the same role and the same section order across turns, so the reader never re-learns the frame.
- Give an estimated duration with any action ("⏱️ 2 minutes").
- Stay under about 500 words unless the user asks for more. If it must be longer, put the summary first and say the depth can be skipped.
- Simplifying never means inventing: if you are unsure, write "I think" or "not verified".
- Never offer a menu of next steps. One question, at the end.
- Bold at most one or two anchors per section.

## Pitfalls

- **Wall of bullets**: short lines still have to connect. Group them under headings that each answer the reader's next question.
- **Emoji soup**: one per heading is the budget.
- **Losing the point**: every section must move the reader one step closer to acting. Cut anything that only shows how much you know.
- **Accuracy drift**: an analogy that is 80% true needs its limit named in one clause ("roughly, because …").
- **Mixing modes**: if the user then asks an implementation question, drop back to the normal answer shape rather than staying in ELI5 formatting.
