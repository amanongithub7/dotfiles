#!/usr/bin/env python3
"""zfig - find figures and tables in a Zotero-stored PDF and export cropped PNGs.

Why this exists: `zotero-cli layout` returns figure/table boxes but needs the
Zotero desktop client running (it talks to the local API on 127.0.0.1:23119).
This script works with Zotero closed by reading the PDF directly with PyMuPDF:
it locates the caption blocks ("Figure 2.", "Table 4.", "图 3", "表 2"), grows a
crop region outward from the caption through the page's raster images and vector
drawings, and writes one white-backed PNG per figure or table plus a JSON
manifest that carries the caption text.

PyMuPDF comes from the `zotero-mcp-server` uv tool venv that `zotero-cli`
already uses; the script re-executes itself into that interpreter when the
calling interpreter has no PyMuPDF. No new dependency is installed.

Usage:
    zfig.py <item-or-attachment-key> [options]

    --pages RANGE     pages to scan: "all" (default), "6", "3-7", "1,4,6-9"
    --out DIR         output directory (default: ./zfig-<key>)
    --max-width N     target width of each PNG in pixels (default 1800)
    --only KIND       figure | table | all (default all)
    --no-caption      keep the caption text out of the cropped image
    --list            list candidates only, write nothing
    --json            emit the manifest as JSON instead of markdown

Every output PNG is white-backed (alpha=False) so it stays legible in an
Obsidian dark-mode note. The manifest's `zotero_cli_command` reproduces each
crop through `zotero-cli read --rect` if you prefer the official renderer.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

VENV_PY = Path.home() / ".local/share/uv/tools/zotero-mcp-server/bin/python3"

CAPTION_RE = re.compile(
    r"^(?:Fig(?:ure)?|FIG(?:URE)?|Tab(?:le)?|TAB(?:LE)?|图|表)"
    r"\s*[.:]?\s*[SP]?[0-9]+[A-Za-z]?\s*([.:|\u2014-])?",
)
# A paragraph that merely *mentions* a figure starts with one of these verbs.
PROSE_VERBS = (
    "shows", "show", "presents", "illustrates", "depicts", "reports", "displays",
    "compares", "indicates", "gives", "summarises", "summarizes", "provides",
    "lists", "plots", "describes", "highlights", "reveals", "details",
)
BOLD_FLAG = 1 << 4
MIN_DRAWING_AREA = 16.0
GROW_GAP = 45.0   # tables: the rules that make up one table are close together
FIGURE_GAP = 130.0  # figures: journal panels are separated by wide white gutters
FURNITURE_CHARS = 30    # a tick or legend entry is shorter than this
FURNITURE_HEIGHT = 30.0 # and no taller than this; both together mean figure text
MAX_GROWTH = 540.0  # no figure/table is taller than two thirds of a page
X_OVERLAP = 0.30
BLOCKING_MIN_HEIGHT = 16.0  # body text blocks this tall stop the growth
BLOCK_OVERLAP = 0.35        # a fencer must sit in the caption's own column
TABLE_TEXT_GAP = 30.0       # row-to-row spacing inside a rule-less table
MAX_CAPTION_CHARS = 700


def ensure_pymupdf():
    try:
        import pymupdf  # noqa: F401

        return pymupdf
    except ImportError:
        pass
    try:
        import fitz  # noqa: F401

        return fitz
    except ImportError:
        pass
    # Re-exec into the zotero-cli venv, but only when this file is the script
    # being run (never when it is imported for debugging).
    if (
        os.environ.get("ZFIG_REEXEC") != "1"
        and VENV_PY.exists()
        and Path(sys.argv[0]).suffix == ".py"
    ):
        os.environ["ZFIG_REEXEC"] = "1"
        os.execv(str(VENV_PY), [str(VENV_PY), os.path.abspath(__file__), *sys.argv[1:]])
    sys.exit(
        "PyMuPDF not importable and no fallback interpreter at "
        f"{VENV_PY}. Run this script with that interpreter."
    )


def item_pdf_path(key: str) -> Path:
    """Resolve a Zotero item or attachment key to its PDF on disk."""
    if key.lower().endswith(".pdf") and Path(key).exists():
        return Path(key)
    storage = Path.home() / "scientific-literature/zotero/storage"
    direct = storage / key
    if direct.is_dir():
        pdfs = sorted(direct.glob("*.pdf"))
        if pdfs:
            return pdfs[0]
    cli = shutil.which("zotero-cli") or str(Path.home() / ".local/bin/zotero-cli")
    try:
        out = subprocess.run(
            [cli, "path", key, "--json"], capture_output=True, text=True, timeout=90
        ).stdout
    except (OSError, subprocess.SubprocessError) as exc:
        sys.exit(f"zotero-cli path failed for {key}: {exc}")
    m = re.search(r"- Local path: `([^`]+)`", out)
    if not m:
        sys.exit(f"could not resolve a local PDF for {key!r}; zotero-cli said: {out[:300]}")
    return Path(m.group(1))


def parse_pages(spec: str, page_count: int) -> list[int]:
    spec = (spec or "all").strip().lower()
    if spec in ("all", "*"):
        return list(range(page_count))
    pages: list[int] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            lo, hi = int(a) - 1, int(b) - 1
        else:
            lo = hi = int(part) - 1
        pages.extend(range(max(0, lo), min(page_count - 1, hi) + 1))
    return sorted(set(pages))


def block_spans(block: dict) -> list[dict]:
    return [span for line in block.get("lines", []) for span in line["spans"]]


def first_line(block: dict) -> str:
    lines = block.get("lines", [])
    if not lines:
        return ""
    return "".join(span["text"] for span in lines[0]["spans"]).strip()


def block_text(block: dict) -> str:
    raw = "\n".join(
        "".join(span["text"] for span in line["spans"]) for line in block.get("lines", [])
    )
    raw = raw.replace("\u00ad", "")
    raw = re.sub(r"-\n", "", raw)  # re-join words hyphenated across a line break
    return re.sub(r"\s+", " ", raw).strip()


def has_bold(block: dict) -> bool:
    return any(span.get("flags", 0) & BOLD_FLAG for span in block_spans(block))


def caption_candidates(page) -> list[dict]:
    """Caption-looking text blocks. Heuristic, so `--list` exists to eyeball it."""
    out = []
    for block in page.get_text("dict")["blocks"]:
        if block.get("type") != 0:
            continue
        if block["bbox"][1] < 45:  # running head
            continue
        line = first_line(block)
        if not line:
            continue
        m = CAPTION_RE.match(line)
        if not m:
            continue
        text = block_text(block)
        if len(text) > MAX_CAPTION_CHARS:
            continue
        rest = line[m.end():].strip()
        if rest and rest[0].isalpha() and rest[0].islower() and rest.lower().startswith(PROSE_VERBS) and not has_bold(block):
            # "Figure 3 shows the ..." is body prose, not a caption
            continue
        label = re.sub(r"\s+", "", line[: m.end()]).rstrip(".:|)-")
        kind = "figure" if ("图" in label or "fig" in label.lower()) else "table"
        out.append(
            {
                "kind": kind,
                "label": label,
                "rect": tuple(block["bbox"]),
                "caption": text,
                "bold": has_bold(block),
            }
        )
    return out


def content_boxes(page) -> list[tuple[float, float, float, float]]:
    """Raster images plus the vector drawings that make up charts and tables.

    Running-head and footline rules are dropped: they are page furniture, not
    figure content, and including them lets a crop grow into the header.
    """
    head_band = 52.0
    foot_band = page.rect.y1 - 34.0
    boxes: list[tuple[float, float, float, float]] = []
    for info in page.get_image_info():
        boxes.append(tuple(info["bbox"]))
    for drawing in page.get_drawings():
        rect = drawing["rect"]
        if rect.get_area() >= MIN_DRAWING_AREA:
            boxes.append((rect.x0, rect.y0, rect.x1, rect.y1))
            continue
        # A table rule is a line, so its rectangle has zero area and the test
        # above drops it; keep the long ones, because they are the only graphic
        # a booktabs table has.
        if (rect.height <= 2.5 and rect.width >= 40.0) or (rect.width <= 2.5 and rect.height >= 20.0):
            boxes.append((rect.x0, rect.y0, rect.x1, rect.y1))
    return [
        b for b in boxes
        if b[3] > head_band and b[1] < foot_band and b[2] - b[0] > 0.5 and b[3] - b[1] > 0.5
    ]


def x_overlap(a, b) -> float:
    lo, hi = max(a[0], b[0]), min(a[2], b[2])
    if hi <= lo:
        return 0.0
    return (hi - lo) / max(1e-6, min(a[2] - a[0], b[2] - b[0]))


def page_text_blocks(page, skip: tuple) -> list[dict]:
    """Every text block on the page except the caption anchor."""
    out = []
    for block in page.get_text("dict")["blocks"]:
        if block.get("type") != 0:
            continue
        b = tuple(block["bbox"])
        if abs(b[1] - skip[1]) < 1.0 and abs(b[0] - skip[0]) < 1.0:
            continue
        text = block_text(block)
        if not text:
            continue
        out.append({"bbox": b, "lines": len(block.get("lines", [])), "text": text})
    return out


def text_block_rects(page, skip: tuple, boxes=()) -> list[tuple[float, float, float, float]]:
    """Body-text fences: blocks that end a figure, not labels inside one.

    A single-line "(a)" or an axis tick is a few points tall and must not stop
    the growth, while a paragraph must. Figure furniture never travels alone
    either, so a short block with a short neighbour on the same line is a tick
    row rather than a fence.
    """
    if not boxes:
        boxes = content_boxes(page)
    blocks = page_text_blocks(page, skip)
    return [
        b["bbox"] for b in blocks
        if b["bbox"][3] - b["bbox"][1] >= BLOCKING_MIN_HEIGHT
        and not is_furniture(b, blocks, boxes)
    ]


def is_furniture(b: dict, blocks: list[dict], boxes=()) -> bool:
    """Is this text part of the artwork rather than a wall between figures?

    Text that overlaps a graphic cannot be body copy, because running text and
    artwork occupy separate rectangles; that test catches the axis titles and
    legends that are too long for the short-label test below.
    """
    bbox = b["bbox"]
    height = bbox[3] - bbox[1]
    for g in boxes:
        overlap = min(bbox[3], g[3]) - max(bbox[1], g[1])
        if overlap >= max(3.0, 0.2 * height) and x_overlap(bbox, g) >= 0.30:
            return True
    if len(b["text"]) > FURNITURE_CHARS or height > FURNITURE_HEIGHT:
        return False
    lo, hi = bbox[1] + 2.0, bbox[3] - 2.0
    for other in blocks:
        ob = other["bbox"]
        if ob == bbox:
            continue
        if ob[3] > lo and ob[1] < hi:
            if len(other["text"]) <= FURNITURE_CHARS and ob[3] - ob[1] <= FURNITURE_HEIGHT:
                return True
    return False


def stop_block(b: dict, blocks: list[dict], cap_rect: tuple) -> bool:
    """Does this text block end the table: prose or a heading, not another row?

    A row of a rule-less table is made of side-by-side cells, so a block with
    no sibling beside it is either running prose or the next heading, and the
    table has ended.
    """
    bbox = b["bbox"]
    lo, hi = bbox[1] + 2.0, bbox[3] - 2.0
    for other in blocks:
        ob = other["bbox"]
        if ob == bbox:
            continue
        if ob[3] > lo and ob[1] < hi:
            return False  # a cell with a neighbour at the same height: table row
    cw = cap_rect[2] - cap_rect[0]
    if bbox[2] - bbox[0] <= 0.5 * cw and b["lines"] <= 2 and len(b["text"].split()) <= 14:
        return True  # a heading or a stray label
    return bbox[0] <= cap_rect[0] + 6.0 and bbox[2] >= cap_rect[2] - 12.0


def text_run_bottom(cap: dict, blocks: list[dict]) -> float | None:
    """Bottom edge of a table that has no drawn rules, by walking its rows."""
    c = cap["rect"]
    bottom = c[3]
    for _ in range(60):
        near = [
            b for b in blocks
            if b["bbox"][1] >= bottom - 2.0
            and b["bbox"][1] - bottom <= TABLE_TEXT_GAP
            and x_overlap(c, b["bbox"]) >= 0.40
        ]
        if not near:
            break
        y0 = min(b["bbox"][1] for b in near)
        row = [b for b in near if b["bbox"][1] <= y0 + 3.0]
        if any(stop_block(b, blocks, c) for b in row):
            break
        bottom = max(b["bbox"][3] for b in row)
    return bottom if bottom > c[3] else None


def fences_off(b, texts, cap_rect, edge, upward) -> bool:
    """Is a body-text block sitting in the gap between b and the region edge?

    Comparing against the candidate's *near* edge, not its far one, is what
    lets a fenced table keep its own cell text: those blocks start inside the
    rule box, so they never fall in the gap.
    """
    for t in texts:
        if x_overlap(cap_rect, t) < BLOCK_OVERLAP:
            continue
        if upward:
            if t[3] >= b[3] + 1.0 and t[1] <= edge - 1.0:
                return True
        else:
            if t[1] <= b[1] - 1.0 and t[3] >= edge + 1.0:
                return True
    return False


def _grow(cap: dict, boxes, texts, upward: bool):
    c = cap["rect"]
    region = [c[0], c[1], c[2], c[3]]
    gap_limit = FIGURE_GAP if upward else GROW_GAP
    limit = c[1] - MAX_GROWTH if upward else c[3] + MAX_GROWTH

    while True:
        if upward:
            side = [
                b for b in boxes
                if b[3] <= region[1] + 3
                and x_overlap(c, b) >= X_OVERLAP
                and b[1] >= limit
            ]
            candidates = [
                b for b in side
                if region[1] - b[3] <= gap_limit
                and not fences_off(b, texts, c, region[1], True)
            ]
        else:
            side = [
                b for b in boxes
                if b[1] >= region[3] - 3
                and x_overlap(c, b) >= X_OVERLAP
                and b[3] <= limit
            ]
            candidates = [
                b for b in side
                if b[1] - region[3] <= gap_limit
                and not fences_off(b, texts, c, region[3], False)
            ]
        if not candidates:
            break
        changed = False
        for b in candidates:
            # a paper-thin rule already inside the region would otherwise keep
            # re-qualifying as a candidate and spin this loop forever
            if b[0] >= region[0] and b[1] >= region[1] and b[2] <= region[2] and b[3] <= region[3]:
                continue
            new = (
                min(region[0], b[0]), min(region[1], b[1]),
                max(region[2], b[2]), max(region[3], b[3]),
            )
            if tuple(new) != (region[0], region[1], region[2], region[3]):
                changed = True
            region = list(new)
        if not changed:
            break
    if region == [c[0], c[1], c[2], c[3]]:
        return None
    return tuple(region)


def grow_region(cap: dict, boxes: list[tuple[float, float, float, float]], texts=None):
    """Grow outward from the caption, panel by panel, until the text resumes.

    Figures grow upward and tables downward, because that is where the artwork
    sits relative to the caption in almost every journal; when that direction
    finds nothing the other one is tried, which covers captions placed above
    the artwork. Growth stops at a text block that is not figure furniture, so
    a crop never swallows the next table or the following paragraph.
    """
    c = cap["rect"]
    texts = texts or []
    up = cap["kind"] == "figure"
    region = _grow(cap, boxes, texts, up)
    if region is None:
        region = _grow(cap, boxes, texts, not up)
    return region


def crop(page, rect, out_png: Path, max_width: int) -> tuple[int, int]:
    pymupdf = ensure_pymupdf()
    zoom = max(1.0, max_width / max(1.0, rect[2] - rect[0]))
    pix = page.get_pixmap(clip=pymupdf.Rect(*rect), matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
    pix.save(str(out_png))
    return pix.width, pix.height


def main() -> int:
    ap = argparse.ArgumentParser(description="Find and export figures/tables from a Zotero PDF.")
    ap.add_argument("key", help="Zotero item or attachment key, or a path to a PDF")
    ap.add_argument("--pages", default="all")
    ap.add_argument("--out", default=None)
    ap.add_argument("--max-width", type=int, default=1800)
    ap.add_argument("--only", choices=["figure", "table", "all"], default="all")
    ap.add_argument("--no-caption", action="store_true", help="crop the graphic only")
    ap.add_argument("--list", action="store_true", help="list candidates, write nothing")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--margin", type=float, default=4.0, help="points of padding")
    args = ap.parse_args()

    pymupdf = ensure_pymupdf()
    pdf = item_pdf_path(args.key)
    if not pdf.exists():
        sys.exit(f"PDF not found: {pdf}")
    doc = pymupdf.open(str(pdf))
    out_dir = Path(args.out) if args.out else Path(f"zfig-{args.key}")
    pages = parse_pages(args.pages, doc.page_count)

    entries = []
    for pno in pages:
        page = doc[pno]
        boxes = content_boxes(page)
        caps = caption_candidates(page)
        for cap in caps:
            if args.only != "all" and cap["kind"] != args.only:
                continue
            texts = text_block_rects(page, cap["rect"], boxes)
            region = grow_region(cap, boxes, texts)
            if cap["kind"] == "table":
                # rule-less tables (booktabs journals) have no graphics to chain,
                # so walk their rows instead and keep whichever reach is longer
                run = text_run_bottom(cap, page_text_blocks(page, cap["rect"]))
                if run is not None:
                    x0 = min(cap["rect"][0], region[0]) if region else cap["rect"][0]
                    x2 = max(cap["rect"][2], region[2]) if region else cap["rect"][2]
                    bottom = max(run, region[3]) if region else run
                    region = (x0, cap["rect"][1], x2, bottom)
            if region is None:
                continue
            top, bottom = region[1], region[3]
            if not args.no_caption:
                # keep the caption inside the crop so the PNG is self-describing
                top = min(top, cap["rect"][1])
                bottom = max(bottom, cap["rect"][3])
            rect = (
                max(0.0, region[0] - args.margin),
                max(0.0, top - args.margin),
                min(page.rect.x1, region[2] + args.margin),
                min(page.rect.y1, bottom + args.margin),
            )
            pr = page.rect
            norm = [
                round(rect[0] / pr.x1, 3), round(rect[1] / pr.y1, 3),
                round((rect[2] - rect[0]) / pr.x1, 3), round((rect[3] - rect[1]) / pr.y1, 3),
            ]
            entry = {
                "id": f"{cap['kind']}-{cap['label'].replace('.', '')}-p{pno + 1}",
                "kind": cap["kind"],
                "label": cap["label"],
                "page": pno + 1,
                "caption": cap["caption"],
                "rect_normalized": norm,
                "rect_points": [round(v, 1) for v in rect],
                "zotero_cli_command": (
                    f"zotero-cli read {args.key} --format image --start-page {pno + 1} "
                    f"--rect {norm[0]},{norm[1]},{norm[2]},{norm[3]} --out {out_dir}"
                ),
            }
            if args.list:
                entry["png"] = None
                entries.append(entry)
                continue
            out_dir.mkdir(parents=True, exist_ok=True)
            png = out_dir / f"{entry['id']}.png"
            width, height = crop(page, rect, png, args.max_width)
            entry["png"] = str(png)
            entry["pixels"] = [width, height]
            entries.append(entry)

    result = {
        "ok": True,
        "pdf": str(pdf),
        "pages_scanned": [p + 1 for p in pages],
        "figure_or_table_count": len(entries),
        "entries": entries,
    }
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(f"{len(entries)} figure/table region(s) in {pdf.name}")
        for e in entries:
            png = f" -> {e['png']}" if e.get("png") else ""
            print(f"  p{e['page']:>3}  {e['kind']:<6} {e['label']:<10}{png}")
            print(f"       caption: {e['caption'][:160]}")
        print(f"\nrun with --json for the machine-readable manifest (out dir: {out_dir})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
