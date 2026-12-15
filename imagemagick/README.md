# ImageMagick fonts (macOS)

`type.xml` here is a font map for ImageMagick 7. `~/.config/ImageMagick` is a
symlink to this directory, and that path is one of the places ImageMagick
searches for its `type.xml` configuration file.

## Why this exists

Homebrew builds ImageMagick without pango and ships an *empty* `type.xml`
(`/opt/homebrew/etc/ImageMagick-7/type.xml` holds an empty `<typemap>`). The
side effect is that `magick -list font` reports no fonts at all, so ImageMagick
falls back to an empty font name whenever it has to draw text. The internal
SVG renderer is the common case: rasterising a figure whose `<text>` elements
go through `annotate.c` -> `RenderFreetype` fails with

```
identify: unable to read font `' @ error/annotate.c/RenderFreetype/1665.
```

and exits non-zero even though it printed the image dimensions on stdout. Any
tool that shells out to `magick identify` (image.nvim's `magick_cli` processor,
snacks.image) then treats the image as broken. Clicking a paper note that
embeds a remote `.svg` figure is the usual way to hit it in Neovim, because
ImageMagick sniffs the downloaded bytes and routes them to the SVG coder
regardless of the file extension.

## What it does

Every entry is an alias for a font that ships with macOS in
`/System/Library/Fonts/Supplemental`, grouped into sans, serif, monospace and
CJK families, with regular/bold/italic/bold-italic variants:

| Requested family (examples) | Resolves to |
| --- | --- |
| `Helvetica`, `Arial`, `DejaVu Sans`, `sans-serif`, `system-ui` | Arial |
| `Times New Roman`, `serif`, `DejaVu Serif`, `Georgia` | Times New Roman |
| `Courier New`, `monospace`, `Menlo`, `Monaco`, `Consolas` | Courier New |
| `PingFang SC`, `Songti SC`, `Arial Unicode MS` | Arial Unicode |

Families that are not listed still fall back to a real font, so text is drawn
rather than silently dropped. Glyph widths come from the substitute font, which
matters only if you re-measure text inside ImageMagick; a figure rendered at a
fixed size looks the same to the eye.

## How to check it is active

```sh
magick -list font | grep -c 'Font:'   # 170 with this map, 0 without it
```

To add a family, append one `<type .../>` line to the `<typemap>` in
`type.xml`. A `type` needs `name` (no spaces), `family`, `fullname`, `weight`,
`style`, `format`, `foundry`, `glyphs` and `metrics`, where `glyphs` and
`metrics` are absolute paths to the same `.ttf` file for TrueType fonts. Do not
add `encoding="None"`: freetype rejects it with `unrecognized font encoding`.

Two parser quirks are worth knowing, because both fail silently and leave
`magick -list font` empty:

1. Keep every XML comment **below** the `<!DOCTYPE ...>` block. When a comment
   comes first, ImageMagick's XML parser does not apply the internal subset,
   and then ignores every `<type>` entry in the file.
2. Check the count after editing, since ImageMagick reports no error at all.
