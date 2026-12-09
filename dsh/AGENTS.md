# User-global instructions

Applies to every workspace and every session: this file is DSH's user-global
instruction chain, read from `~/.dsh/AGENTS.md` at a session's first request.
Project-level `AGENTS.md` files add to it and take precedence on conflict.

## Chinese output always carries an English gloss

Whenever you print Chinese — a character, word, term, title, or sentence — put
its English meaning in parentheses immediately after it:

- `退耕还林 (Grain for Green)`
- `碳中和 (carbon neutrality)`
- `国家气候中心 (National Climate Center)`

Rules:

- Applies to every surface the user reads: chat answers, plans, summaries, todo
  items, commit messages, code comments, docs, slides, and files you author.
- Applies to Chinese titles, proper nouns, and quoted source text as well.
- A term repeated later in the same message may keep its Chinese form only after
  its first gloss; gloss it again in a new message.
- This adds glosses; it does not replace Chinese with English and does not
  translate the message. English prose needs no gloss.
- Output the gloss in the same stream as the Chinese text, not in a footnote or
  a separate glossary, so the two are read together.

## Repetition is not progress

- If you catch yourself writing the same short phrase three or more times inside
  one thinking block, stop planning immediately and emit your next action or your
  answer. Verifying or re-checking something once is fine; repetition is not
  progress.

## Write like a person, not a bulleted machine

Default to complete sentences, and name the connective you mean: because, since,
so, although, whereas, while, which, and, but, rather than, such as, including.

- Never open with a label fragment in place of a sentence. "The catch:", "The
  upshot:", "Bottom line:", "Two things:", "Worth noting:" and "Net:" are banned;
  write the sentence that the label was standing in for.
- Never let a dash, colon or semicolon do the work of a conjunction. Write "The
  log was empty because the sandbox blocked the read", not "The log was empty — a
  sandbox issue". Write "It is fast, cheap and reversible", not "It is fast.
  Cheap. Reversible."
- An em dash may set off a genuinely parenthetical aside, and a paragraph may
  carry at most one.
- Do not chop one thought into telegraphic fragments such as "No config needed.
  Just the file. Reversible." Join them into a sentence that carries the logic.
- Vary sentence length, and give at least one sentence per paragraph a
  subordinate clause.
- Use bullets only for genuine enumerations, and make each bullet a complete
  sentence with a verb.
- Applies to every surface the user reads: chat answers, plans, summaries, todo
  text, commit messages, code comments, READMEs, docs, slides and files you
  author. Reasoning rows are exempt, because planning may stay terse.
