"""Build flat SVG logo options for the File to PDF rebrand.

The wordmark and the small "PDF" block lettering are converted to outlines from
Plus Jakarta Sans (SIL Open Font License) so the SVG files render identically
without a font installed.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "logos"
FONT_PATH = (
    ROOT.parent.parent
    / "web"
    / "node_modules"
    / "@fontsource-variable"
    / "plus-jakarta-sans"
    / "files"
    / "plus-jakarta-sans-latin-wght-normal.woff2"
)

INK = "#111827"
DARK_INK = "#F8FAFC"
BLUE = "#1E3A8A"
RED = "#B3261E"
PAPER = "#F3F6FC"

_font_cache: dict[int, TTFont] = {}


def font_at(weight: int) -> TTFont:
    if weight not in _font_cache:
        variable = TTFont(str(FONT_PATH))
        _font_cache[weight] = instantiateVariableFont(variable, {"wght": weight}, inplace=False)
    return _font_cache[weight]


def text_width(text: str, size: float, weight: int = 700, tracking: float = 0.0) -> float:
    font = font_at(weight)
    cmap = font.getBestCmap()
    hmtx = font["hmtx"]
    upm = font["head"].unitsPerEm
    scale = size / upm
    total = 0.0
    for i, ch in enumerate(text):
        glyph = cmap[ord(ch)]
        total += hmtx[glyph][0] * scale
        if i < len(text) - 1:
            total += tracking
    return total


def text_path(
    text: str,
    size: float,
    x: float,
    y: float,
    weight: int = 700,
    tracking: float = 0.0,
    anchor: str = "start",
) -> str:
    font = font_at(weight)
    glyph_set = font.getGlyphSet()
    cmap = font.getBestCmap()
    hmtx = font["hmtx"]
    upm = font["head"].unitsPerEm
    scale = size / upm
    width = text_width(text, size, weight, tracking)
    if anchor == "middle":
        x -= width / 2
    elif anchor == "end":
        x -= width
    cursor = x
    parts: list[str] = []
    for i, ch in enumerate(text):
        glyph_name = cmap[ord(ch)]
        pen = SVGPathPen(glyph_set)
        transform = TransformPen(pen, (scale, 0, 0, -scale, cursor, y))
        glyph_set[glyph_name].draw(transform)
        commands = pen.getCommands()
        if commands:
            parts.append(commands)
        cursor += hmtx[glyph_name][0] * scale
        if i < len(text) - 1:
            cursor += tracking
    return " ".join(parts)


@dataclass(frozen=True)
class Palette:
    accent: str
    ink: str
    paper: str
    pdf_text: str


def logo_light(accent: str) -> Palette:
    return Palette(accent=accent, ink=INK, paper="#FFFFFF", pdf_text="#FFFFFF")


def logo_dark(accent: str) -> Palette:
    return Palette(accent=accent, ink=DARK_INK, paper="#FFFFFF", pdf_text="#FFFFFF")


# ---------------------------------------------------------------------------
# Marks (64 x 64 coordinate system)
# ---------------------------------------------------------------------------


def mark_a(p: Palette, *, icon: bool = False) -> str:
    """Arrow Feed: a folded document, a curved arrow and a solid PDF block."""
    line_opacity = "0.32"
    lines = (
        ""
        if icon
        else f'<path d="M14 23 H25 M14 30.2 H21" fill="none" stroke="{p.ink}" stroke-opacity="{line_opacity}" stroke-width="3.2" stroke-linecap="round"/>'
    )
    pdf_size = 8.75
    pdf_width = text_width("PDF", pdf_size, 800, tracking=-0.15)
    return f"""  <path d="M13 5 H29 L40 16 V51 A7 7 0 0 1 33 58 H13 A7 7 0 0 1 6 51 V12 A7 7 0 0 1 13 5 Z" fill="none" stroke="{p.ink}" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M29 5 V16 H40" fill="none" stroke="{p.ink}" stroke-width="3.5" stroke-linejoin="round"/>
  {lines}
  <path d="M13 41 H21.5 C26.5 41 25.5 34 31.5 34" fill="none" stroke="{p.accent}" stroke-width="4.1" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M31.5 28.9 L37 34 L31.5 39.1" fill="none" stroke="{p.accent}" stroke-width="4.1" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="38.6" y="24.4" width="22.4" height="19.2" rx="5" fill="{p.accent}"/>
  <path d="{text_path('PDF', pdf_size, 49.8, 37.15, 800, -0.15, 'middle')}" fill="{p.pdf_text}"/>"""


def mark_b(p: Palette, *, icon: bool = False) -> str:
    """Arrow P: the arrow points straight into the outlined letters PDF."""
    lines = (
        ""
        if icon
        else f'<path d="M11 22 H21 M11 29.2 H17.5" fill="none" stroke="{p.ink}" stroke-opacity="0.32" stroke-width="3.1" stroke-linecap="round"/>'
    )
    pdf_size = 13.2
    return f"""  <path d="M11 4 H25 L36 14.5 V51 A7 7 0 0 1 29 58 H11 A7 7 0 0 1 4 51 V11 A7 7 0 0 1 11 4 Z" fill="none" stroke="{p.ink}" stroke-width="3.4" stroke-linejoin="round"/>
  <path d="M25 4 V14.5 H36" fill="none" stroke="{p.ink}" stroke-width="3.4" stroke-linejoin="round"/>
  {lines}
  <path d="M11.5 42 H19.5 C24.5 42 24 35 30 35" fill="none" stroke="{p.accent}" stroke-width="4.1" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M29.8 30.2 L35.6 35.5 L29.8 40.8" fill="none" stroke="{p.accent}" stroke-width="4.1" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="{text_path('PDF', pdf_size, 37.3, 39.3, 800, -0.35)}" fill="{p.accent}"/>"""


def mark_c(p: Palette, *, icon: bool = False) -> str:
    """Tile: solid accent rounded square, white document and arrow into PDF."""
    white = "#FFFFFF"
    pdf_size = 9.4
    pdf_width = text_width("PDF", pdf_size, 800, tracking=-0.15)
    pdf_x = 35.7
    return f"""  <rect x="2" y="2" width="60" height="60" rx="15" fill="{p.accent}"/>
  <path d="M14 9 H27 L37 19 V43 A5.5 5.5 0 0 1 31.5 48.5 H14 A5.5 5.5 0 0 1 8.5 43 V14.5 A5.5 5.5 0 0 1 14 9 Z" fill="none" stroke="{white}" stroke-width="3.1" stroke-linejoin="round"/>
  <path d="M27 9 V19 H37" fill="none" stroke="{white}" stroke-width="3.1" stroke-linejoin="round"/>
  <path d="M14 27 H21 M14 33.5 H18.5" fill="none" stroke="{white}" stroke-opacity="0.6" stroke-width="2.7" stroke-linecap="round"/>
  <path d="M15.5 41.5 H22.5 C26 41.5 25.4 36.5 30 36.5" fill="none" stroke="{white}" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M30 32.4 L34.2 36.5 L30 40.6" fill="none" stroke="{white}" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="{text_path('PDF', pdf_size, pdf_x, 51.4, 800, -0.15)}" fill="{white}"/>"""


MARK_BUILDERS = {"a": mark_a, "b": mark_b, "c": mark_c}
ACCENTS = {"a": BLUE, "b": RED, "c": BLUE}


# ---------------------------------------------------------------------------
# Full lockup
# ---------------------------------------------------------------------------

LOCKUP_H = 56
WORD_SIZE = 27.5
WORD_TRACKING = -0.55
WORD_X = 72
WORD_BASELINE = 35.4


def wordmark_width() -> float:
    return text_width("File to PDF", WORD_SIZE, 700, WORD_TRACKING)


def lockup_svg(mark_key: str, palette: Palette, *, title: str) -> str:
    width = round(WORD_X + wordmark_width() + 4.5, 2)
    mark_svg = MARK_BUILDERS[mark_key](palette)
    word_d = text_path("File to PDF", WORD_SIZE, WORD_X, WORD_BASELINE, 700, WORD_TRACKING)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {LOCKUP_H}" width="{width}" height="{LOCKUP_H}" role="img" aria-label="{title}">
  <title>{title}</title>
  <g transform="translate(0 1.5) scale(0.84)">
{mark_svg}
  </g>
  <path d="{word_d}" fill="{palette.ink}"/>
</svg>
"""


def icon_svg(mark_key: str, palette: Palette, *, title: str, view_box: str = "0 0 64 64") -> str:
    mark_svg = MARK_BUILDERS[mark_key](palette)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view_box}" role="img" aria-label="{title}">
  <title>{title}</title>
{mark_svg}
</svg>
"""


def favicon_svg(mark_key: str, palette: Palette) -> str:
    """32px-friendly simplification: thicker strokes and no page content lines."""
    mark_svg = MARK_BUILDERS[mark_key](palette, icon=True)
    if mark_key == "a":
        return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="File to PDF">
  <title>File to PDF</title>
  <g fill="none" stroke="{palette.ink}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
    <path d="M13 4 H29 L41 16 V51 A6 6 0 0 1 35 58 H13 A7 7 0 0 1 6 51 V11 A7 7 0 0 1 13 4 Z"/>
    <path d="M29 4 V16 H41"/>
  </g>
  <path d="M12 41 H21 C27 41 26 33 32 33" fill="none" stroke="{palette.accent}" stroke-width="5.6" stroke-linecap="round"/>
  <path d="M31.5 27 L38 33.5 L31.5 40" fill="none" stroke="{palette.accent}" stroke-width="5.6" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="38" y="22.5" width="24" height="21" rx="5.5" fill="{palette.accent}"/>
  <path d="{text_path('PDF', 9.8, 50, 37.5, 800, -0.1, 'middle')}" fill="#FFFFFF"/>
</svg>
"""
    if mark_key == "b":
        return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="File to PDF">
  <title>File to PDF</title>
  <g fill="none" stroke="{palette.ink}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
    <path d="M11 4 H25 L36 14.5 V51 A7 7 0 0 1 29 58 H11 A7 7 0 0 1 4 51 V11 A7 7 0 0 1 11 4 Z"/>
    <path d="M25 4 V14.5 H36"/>
  </g>
  <path d="M11 42 H19 C25 42 24 35 30 35" fill="none" stroke="{palette.accent}" stroke-width="5.6" stroke-linecap="round"/>
  <path d="M30 29.3 L36.6 35.5 L30 41.7" fill="none" stroke="{palette.accent}" stroke-width="5.6" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="{text_path('PDF', 14, 37, 40.6, 800, -0.45)}" fill="{palette.accent}"/>
</svg>
"""
    # Tile favicon: same tile, slightly fewer interior details for small sizes.
    white = "#FFFFFF"
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="File to PDF">
  <title>File to PDF</title>
  <rect x="2" y="2" width="60" height="60" rx="15" fill="{palette.accent}"/>
  <path d="M14 8 H27 L37 18 V42 A6 6 0 0 1 31 48 H14 A6 6 0 0 1 8 42 V14 A6 6 0 0 1 14 8 Z" fill="none" stroke="{white}" stroke-width="4" stroke-linejoin="round"/>
  <path d="M27 8 V18 H37" fill="none" stroke="{white}" stroke-width="4" stroke-linejoin="round"/>
  <path d="M14 34 H22 C26 34 25 29 30 29" fill="none" stroke="{white}" stroke-width="4" stroke-linecap="round"/>
  <path d="M29.5 24.5 L34.5 29.5 L29.5 34.5" fill="none" stroke="{white}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="{text_path('PDF', 11.2, 33.2, 53.5, 800, -0.2)}" fill="{white}"/>
</svg>
"""


def app_icon_svg(mark_key: str, palette: Palette) -> str:
    """512px app icon with the mark inside a safe area."""
    if mark_key == "c":
        inner = mark_c(palette)
        return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="File to PDF app icon">
  <title>File to PDF</title>
  <g transform="translate(32 32) scale(7)">
{inner}
  </g>
</svg>
"""
    bg = "#FFFFFF" if mark_key == "a" else PAPER
    if mark_key == "b":
        bg = "#FFFFFF"
    inner = MARK_BUILDERS[mark_key](palette)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="File to PDF app icon">
  <title>File to PDF</title>
  <rect x="6" y="6" width="500" height="500" rx="112" fill="{bg}"/>
  <rect x="6" y="6" width="500" height="500" rx="112" fill="none" stroke="{palette.accent}" stroke-opacity="0.16" stroke-width="8"/>
  <g transform="translate(64 64) scale(6)">
{inner}
  </g>
</svg>
"""


def main() -> None:
    options = {
        "a": ("option-a-arrow-feed", BLUE, "Option A - Arrow Feed"),
        "b": ("option-b-arrow-p", RED, "Option B - Arrow P"),
        "c": ("option-c-tile", BLUE, "Option C - Tile"),
    }
    for key, (slug, accent, label) in options.items():
        folder = OUT / slug
        folder.mkdir(parents=True, exist_ok=True)
        light = logo_light(accent)
        dark = logo_dark(accent)
        (folder / "logo-light.svg").write_text(
            lockup_svg(key, light, title=f"File to PDF - {label}"), encoding="utf-8"
        )
        (folder / "logo-dark.svg").write_text(
            lockup_svg(key, dark, title=f"File to PDF - {label}"), encoding="utf-8"
        )
        (folder / "icon.svg").write_text(
            icon_svg(key, light, title=f"File to PDF icon - {label}"), encoding="utf-8"
        )
        (folder / "favicon.svg").write_text(favicon_svg(key, light), encoding="utf-8")
        (folder / "app-icon.svg").write_text(app_icon_svg(key, light), encoding="utf-8")

    print("wordmark width:", round(wordmark_width(), 2))


if __name__ == "__main__":
    main()
