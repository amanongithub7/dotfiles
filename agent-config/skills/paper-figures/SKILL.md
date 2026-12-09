---
name: paper-figures
description: Cut a figure, table or chart out of a paper's PDF as a PNG, read it with a vision model, and write the description into the Obsidian literature note. Use when a summary, note or answer needs a paper's artwork, when extracted text cannot carry a table or a curve, when the user asks what a figure shows, or when a claim depends on a colour scale, an axis or a column alignment. Covers finding the attachment, cropping the caption's region without Zotero running, reading the crop, and embedding the image in the note.
---

# Figures and tables out of a PDF

A PDF's text layer loses the geometry that made a number meaningful, so a figure
or a table has to be looked at rather than read. This skill cuts the caption's
own region out of the page and hands the PNG to a vision model, which means the
description you write into a note is grounded in the artwork instead of guessed
from stray axis labels in the text layer.

## The pipeline

1. Find the paper, and use either its item key or its PDF attachment key,
   because `zotero-cli path` resolves a parent item to its PDF on its own:

   ```bash
   zotero-cli --json search "<title or author>" --limit 5 --detail keys_only
   ```

2. Crop every figure and table on the pages you need. The script prints one PNG
   per caption plus the JSON record you will quote from later:

   ```bash
   python3 ~/dotfiles/agent-config/skills/paper-figures/scripts/zfig.py <KEY> \
       --pages 3,6-7 --out /tmp/paper-figs --json
   ```

3. Read each PNG with `modlens_read_image`, then write its description into the
   note's summary block together with the image link.

## Cropping

`zfig.py` takes the paper key as its only positional argument and finds the PDF
through `zotero-cli path`, so it needs no Zotero client, no GUI and no network.

| Flag | What it does |
|---|---|
| `--pages 3,6-7` | Restricts the scan; the default is every page, which is slow on a long review. |
| `--out DIR` | Where the PNGs go; the default is `zfig-<KEY>` in the current directory. |
| `--only figure` | Keeps figures or tables only; `--only table` is the other half. |
| `--max-width 1800` | Output width in pixels; a PNG comes out this wide, give or take a pixel of rounding. |
| `--margin 0` | Points of padding added around the region, which is useful when a rule sits on the edge. |
| `--no-caption` | Drops the caption from the crop, for when the caption text is already quoted in the note. |
| `--list` | Prints what was found and where without cropping, which is how you tell a miss from a bad crop. |
| `--json` | Prints the full record per caption; without it you get a short human summary. |

Each JSON entry carries `kind`, `label`, `page`, `caption`, `rect_points`,
`rect_normalized`, the `png` path, and a `zotero_cli_command` that reproduces the
same crop through `zotero-cli read <KEY> --format image --start-page N --rect
x,y,w,h` if you ever need it outside this script.

The caption is the anchor, and the region grows from it toward the artwork,
upward for figures and downward for tables, chaining graphics whose gutters are
narrower than the gap limits. Growth stops at a text block that is not figure
furniture, because running text and artwork occupy separate rectangles, so a crop
never swallows the next table or the following paragraph. When the artwork sits
below its caption instead, the other direction is tried.

## Reading the crop

`read_image` fails on this installation's default model with `model
"DeepSeek-V4.1-Flash" does not declare image input`, so use the ModLens bridge:

```
modlens_read_image(path="/tmp/paper-figs/figure-Figure2-p6.png",
                   prompt="Describe every panel, axis, colour scale, unit and
                           annotation. Say whether the figure looks cut off, and
                           transcribe the caption.")
```

Ask for the panel letters, the axis ranges, the colour scales and anything that
looks truncated, because those are the details a summary has to get right. ModLens
routes to the Paratera vision model already configured for this machine, returns
structured evidence with an uncertainty list, and reports which engine answered in
its metadata. Quote its transcription rather than paraphrasing it, and label the
result as a vision reading whenever you put it in a note, so the note keeps the
distinction between what the paper printed and what a model inferred.

A crop that comes back describing only panel (a) is usually a figure that spans
both columns while its caption sits in one, so crop the second column by hand
with `zotero-cli read <KEY> --format image --start-page N --rect <x,y,w,h>` and
read that page too.

## Writing it into the note

Notes live at `~/vaults/climate-crisis/research-papers-🔬/notes/<citekey>.md`,
and their frontmatter carries the key you want already, because the `pdf:` field
holds a deep link of the form `zotero://open-pdf/library/items/<KEY>`. Read that
field first, since it saves a search and names the attachment directly, and fall
back to `zotero-cli --json search "<title>" --limit 5 --detail keys_only` when no
note exists yet.

Write the summary text inside the `{% persist "summary" %}` block and leave the
annotation markers untouched, since Neovim rewrites them from Zotero. Store the
PNGs in `~/vaults/climate-crisis/research-papers-🔬/attachments/`, which is the
attachment folder this vault is configured with, so that a plain filename embed
resolves and the images stay with the rest of the paper's material:

```bash
python3 ~/dotfiles/agent-config/skills/paper-figures/scripts/zfig.py VLKFUQ43 \
    --pages 3-4 --out ~/vaults/climate-crisis/research-papers-🔬/attachments --json
```

```markdown
![Table 1](table-Table1-p3.png)
```

The filename is the entry's `id` field plus `.png`, so quote the path the script
prints instead of reconstructing it from the caption.

Writing into the vault is a change to the user's own notes, so confirm it before
the first edit in a session unless they asked for the note by name.

## What it does well, and what it misses

The caption detector was measured against four papers on 2026-12-09 and found
every label in all four: Zhao et al. 2022 (`VWEUX4IE`, five figures and five
tables across ten pages), Hong et al. 2022 SpectralFormer (`LIT2SIM5`, ten
figures), Lu et al. 2024 Nature Communications (`AUAK8MTT`, four figures) and
Oberoi et al. (`CMREUZYZ`, three tables). Spot checks with the vision model
confirmed a complete five-panel Nature figure plus its full caption, and a
rule-less review table whose rows carry no drawn lines at all.

Three limits are worth knowing before you trust a crop. A figure bigger than
two thirds of a page is capped by design, so it may need `--margin` or a manual
rect. A caption that is set inside the artwork rather than beside it is not
detected, and `--list` is then the honest answer. Finally, when Zotero desktop
is running with "Allow other applications on this computer to communicate with
Zotero" enabled, `zotero-cli layout <KEY> --pages N --json` gives the
authoritative figure and table boxes with captions, which is worth preferring
for anything you are about to quote in a paper.
