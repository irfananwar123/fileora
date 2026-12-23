"""Generate Fileora's self-hosted silver/platinum brand artwork and tool logos.

The assets are plain SVG, need no build step, and are served from Flask's static
folder with long-lived caching. Run from the repository root:

    python scripts/generate_visual_assets.py
"""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "fileora" / "static" / "assets"
TOOLS = ASSETS / "tools"

INK = "#172033"
MUTED = "#64748b"
ACCENT = "#60a5fa"
PAPER = "url(#paper)"
SILVER = "#e2e8f0"


def doc_path(x: float, y: float, w: float, h: float, fold: float = 6) -> str:
    fx = x + w - fold
    fy = y + fold
    return (
        f'<path d="M{x} {y}H{fx}L{x + w} {fy}V{y + h}H{x}Z" fill="{PAPER}" '
        f'stroke="{INK}" stroke-width="2.2" stroke-linejoin="round"/>'
        f'<path d="M{fx} {y}V{fy}H{x + w}" fill="none" stroke="{INK}" '
        f'stroke-width="2.2" stroke-linejoin="round"/>'
    )


def lines(x: float, y: float, widths: tuple[float, ...], gap: float = 4.6) -> str:
    out = []
    for index, width in enumerate(widths):
        out.append(
            f'<path d="M{x} {y + index * gap:.1f}h{width}" fill="none" '
            f'stroke="{MUTED}" stroke-width="1.8" stroke-linecap="round"/>'
        )
    return "".join(out)


def arrow_right(x1: float, x2: float, y: float = 25) -> str:
    x2 = max(x2, x1 + 6)
    return (
        f'<path d="M{x1} {y}H{x2}M{x2 - 4} {y - 4}l4 4-4 4" fill="none" '
        f'stroke="{ACCENT}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'
    )


def photo(x: float, y: float, w: float, h: float, checker: bool = False) -> str:
    out = [
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="4" fill="#fff" stroke="{INK}" stroke-width="2"/>',
        f'<path d="M{x + 1.5} {y + h - 2.2}l{w * 0.33:.1f} {-h * 0.42:.1f}l{w * 0.24:.1f} {h * 0.24:.1f}'
        f'l{w * 0.17:.1f} {-h * 0.22:.1f}l{w * 0.23:.1f} {h * 0.4:.1f}" fill="none" stroke="{INK}" '
        f'stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>',
        f'<circle cx="{x + w * 0.72:.1f}" cy="{y + h * 0.3:.1f}" r="{min(w, h) * 0.12:.1f}" fill="{ACCENT}"/>',
    ]
    if checker:
        cell = min(w, h) * 0.17
        out.append(
            f'<path d="M{x + 1.5} {y + cell + 1.5}h{cell}v{-cell}Z" fill="{INK}" opacity=".18"/>'
            f'<path d="M{x + 1.5 + cell} {y + 1.5}h{cell}v{cell}h{-cell}Z" fill="{INK}" opacity=".18"/>'
        )
    return "".join(out)


def text_lines(x: float, y: float, widths: tuple[float, ...]) -> str:
    out = []
    for index, width in enumerate(widths):
        out.append(
            f'<path d="M{x} {y + index * 5.2:.1f}h{width}" fill="none" stroke="{SILVER}" '
            f'stroke-width="2.2" stroke-linecap="round" opacity="{0.95 if index == 0 else .58}"/>'
        )
    return "".join(out)


def sparkle(cx: float, cy: float, r: float, fill: str = ACCENT) -> str:
    return (
        f'<path d="M{cx} {cy - r}l{r * 0.28:.1f} {r * 0.72:.1f}l{r * 0.72:.1f} {r * 0.28:.1f}'
        f'l{-r * 0.72:.1f} {r * 0.28:.1f}L{cx} {cy + r}l{-r * 0.28:.1f} {-r * 0.72:.1f}'
        f'l{-r * 0.72:.1f} {-r * 0.28:.1f}l{r * 0.72:.1f} {-r * 0.28:.1f}Z" fill="{fill}"/>'
    )


# Rich, distinct colour themes per tool family. Each family gets its own
# gradient, glow and accent so adjacent cards never look alike on the page.
PALETTES = {
    "organize": {"bg": ("#1e3a8a", "#172554", "#070b24"), "accent": "#93c5fd", "glow": "#60a5fa"},
    "optimize": {"bg": ("#155e75", "#083344", "#03131c"), "accent": "#67e8f9", "glow": "#22d3ee"},
    "convert-from-pdf": {"bg": ("#5b21b6", "#3b0764", "#12042b"), "accent": "#c4b5fd", "glow": "#a78bfa"},
    "convert-to-pdf": {"bg": ("#9d174d", "#500724", "#20020f"), "accent": "#f9a8d4", "glow": "#f472b6"},
    "security": {"bg": ("#991b1b", "#450a0a", "#1a0303"), "accent": "#fca5a5", "glow": "#f87171"},
    "image": {"bg": ("#115e59", "#042f2e", "#01110f"), "accent": "#5eead4", "glow": "#2dd4bf"},
    "office": {"bg": ("#92400e", "#451a03", "#1a0802"), "accent": "#fde68a", "glow": "#fbbf24"},
}


def cover_defs(palette: dict[str, str], variant: int) -> str:
    bg1, bg2, bg3 = palette["bg"]
    accent = palette["accent"]
    glow = palette["glow"]
    x1 = 12 + (variant * 29) % 110
    x2 = 390 - (variant * 23) % 110
    cx = 22 + (variant * 17) % 56
    cy = 18 + (variant * 11) % 24
    return f"""<defs>
  <linearGradient id="bg" x1="{x1}" y1="0" x2="{x2}" y2="240" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="{bg1}"/><stop offset=".52" stop-color="{bg2}"/><stop offset="1" stop-color="{bg3}"/>
  </linearGradient>
  <radialGradient id="glow" cx="{cx}%" cy="{cy}%" r="68%">
    <stop offset="0" stop-color="{glow}" stop-opacity=".42"/><stop offset=".48" stop-color="{glow}" stop-opacity=".14"/><stop offset="1" stop-color="{glow}" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="sheen" x1="0" y1="0" x2="400" y2="240" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#ffffff" stop-opacity=".16"/><stop offset=".45" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#ffffff" stop-opacity=".07"/>
  </linearGradient>
  <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffffff" stop-opacity=".3"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset=".62" stop-color="#f1f5f9"/><stop offset="1" stop-color="#dbe4ef"/>
  </linearGradient>
  <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
    <path d="M32 0H0V32" fill="none" stroke="#ffffff" stroke-opacity=".08" stroke-width="1"/>
  </pattern>
</defs>"""


def cover(label: str, art: str, name: str, category: str, variant: int) -> str:
    """Full-bleed coloured artwork with large, high-contrast labels."""
    palette = PALETTES[category]
    accent = palette["accent"]
    glow = palette["glow"]
    art = art.replace(ACCENT, accent)
    title = name.upper()
    if len(title) <= 9:
        title_size, title_spacing = 31, 0.4
    elif len(title) <= 12:
        title_size, title_spacing = 27, 0.3
    elif len(title) <= 15:
        title_size, title_spacing = 23, 0.2
    else:
        title_size, title_spacing = 20, 0.1
    pill_w = max(58, len(label) * 10 + 28)
    pill_x = 380 - pill_w
    ring_x = 318 + (variant % 3) * 24
    ring_y = 186 - (variant % 3) * 14
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240" role="img" aria-label="{name} artwork">
  {cover_defs(palette, variant)}
  <rect width="400" height="240" fill="url(#bg)"/>
  <rect width="400" height="240" fill="url(#grid)"/>
  <rect width="400" height="240" fill="url(#glow)"/>
  <path d="M258 0h142v240H112Z" fill="url(#sheen)"/>
  <circle cx="{ring_x}" cy="{ring_y}" r="92" fill="none" stroke="{accent}" stroke-opacity=".2" stroke-width="1.5"/>
  <circle cx="{ring_x}" cy="{ring_y}" r="126" fill="none" stroke="{accent}" stroke-opacity=".11" stroke-width="1.5"/>
  <path d="M0 188c82-20 164-26 232-14 62 11 112 22 168 16v50H0Z" fill="#020617" opacity=".3"/>
  <ellipse cx="200" cy="213" rx="140" ry="15" fill="#020617" opacity=".52"/>
  <ellipse cx="200" cy="208" rx="112" ry="11" fill="url(#floor)"/>
  <g transform="translate(74 56) scale(3.9)">
    {art}
  </g>
  <text x="20" y="45" font-family="Inter, Arial, Helvetica, sans-serif" font-size="{title_size}" font-weight="800" letter-spacing="{title_spacing}" fill="#ffffff" stroke="#020617" stroke-opacity=".28" stroke-width="3" stroke-linejoin="round" paint-order="stroke">{title}</text>
  <rect x="{pill_x}" y="16" width="{pill_w}" height="32" rx="16" fill="#ffffff" stroke="{accent}" stroke-opacity=".85" stroke-width="1.5"/>
  <text x="{pill_x + pill_w / 2:.1f}" y="37.6" text-anchor="middle" font-family="Inter, Arial, Helvetica, sans-serif" font-size="16.5" font-weight="800" letter-spacing=".6" fill="#0b1220">{label}</text>
  <text x="20" y="227" font-family="Inter, Arial, Helvetica, sans-serif" font-size="9.5" font-weight="700" letter-spacing="1.7" fill="#ffffff" fill-opacity=".68">FILEORA / {category.replace('-', ' ').upper()}</text>
  <rect x="1" y="1" width="398" height="238" rx="20" fill="none" stroke="#ffffff" stroke-opacity=".26" stroke-width="2"/>
</svg>
"""


def build_tools() -> dict[str, str]:
    page = lambda x, y, w, h, fold=6, widths=(10, 8, 11): doc_path(x, y, w, h, fold) + lines(x + 4, y + fold + 4, widths)
    small_pdf = lambda x, y, w, h: page(x, y, w, h, fold=min(6, w * 0.28), widths=(max(4, w - 10), max(3, w - 13)))
    slide = lambda x, y, w, h: (
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="3.5" fill="{PAPER}" stroke="{INK}" stroke-width="2.2"/>'
        f'<rect x="{x + 3.5}" y="{y + 3.5}" width="{w - 7}" height="{h * 0.28:.1f}" rx="1.5" fill="{ACCENT}" opacity=".82"/>'
        + "".join(
            f'<rect x="{x + 4 + i * (w - 8) / 3:.1f}" y="{y + h - 4 - (5 + i * 2.5) * h / 26:.1f}" '
            f'width="{(w - 8) / 5:.1f}" height="{(5 + i * 2.5) * h / 26:.1f}" rx="1" fill="{INK}" opacity=".72"/>'
            for i in range(3)
        )
    )

    out: dict[str, str] = {}

    # Organize
    # Two stacked source pages merge into one combined PDF.
    out["merge-pdf"] = (
        doc_path(7, 9, 16, 18, 4) + lines(11, 16, (8, 6), 4)
        + '<rect x="13" y="15" width="16" height="18" rx="0" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.2"/>'
        + lines(17, 22, (8, 6), 4)
        + arrow_right(31, 37, 25)
        + doc_path(39, 8, 17, 29, 5) + lines(43, 15, (9, 7, 8), 4.4)
    )
    out["split-pdf"] = (
        doc_path(9, 9, 18, 28, 5) + lines(13, 17, (10, 8, 9), 4.4)
        + f'<path d="M25 10v26" fill="none" stroke="{ACCENT}" stroke-width="2" stroke-dasharray="3 3"/>'
        + arrow_right(29, 36, 23)
        + '<rect x="40" y="8" width="15" height="15" rx="2" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.1"/>'
        + lines(44, 13, (7, 5), 4)
        + '<rect x="40" y="26" width="15" height="15" rx="2" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="2.1"/>'
        + lines(44, 31, (7, 5), 4)
    )
    out["extract-pdf-pages"] = (
        doc_path(10, 8, 20, 27, 5) + lines(14, 16, (11, 9, 10), 4.2)
        + doc_path(22, 13, 22, 29, 6) + lines(26, 22, (12, 10, 11), 4.4)
        + f'<path d="M43 8l5 3v9l-5 3V8Z" fill="{ACCENT}"/>'
        + f'<path d="M41 31l4 4 8-9" fill="none" stroke="{ACCENT}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
    )
    out["rotate-pdf"] = (
        f'<path d="M12 27a20 20 0 0 1 34-10" fill="none" stroke="{ACCENT}" stroke-width="2.5" stroke-linecap="round"/>'
        f'<path d="M46 11l2 7-7-1" fill="none" stroke="{ACCENT}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>'
        + '<g transform="rotate(-10 32 27)">' + doc_path(20, 11, 23, 31, 6) + lines(24, 22, (12, 9, 11), 4.4) + '</g>'
    )
    out["add-page-numbers"] = (
        doc_path(17, 8, 29, 32, 7) + lines(22, 19, (15, 13, 16, 10), 4.2)
        + f'<circle cx="39" cy="35" r="5.5" fill="{ACCENT}"/>'
        + '<path d="M39 31.8v6.4M37.4 33.4l1.6-1.6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>'
    )

    # Optimize
    out["compress-pdf"] = (
        doc_path(21, 8, 22, 32, 6) + lines(25, 19, (11, 9, 12), 4.3)
        + f'<path d="M6 26h9M11 22l-5 4 5 4M58 26h-9M53 22l5 4-5 4" fill="none" stroke="{ACCENT}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'
    )
    out["summarize-pdf"] = (
        doc_path(13, 8, 25, 32, 6) + lines(18, 20, (14, 11, 15, 8), 4.3)
        + sparkle(46, 15, 7) + sparkle(52, 28, 3.5, SILVER)
        + f'<path d="M45 36h7" stroke="{ACCENT}" stroke-width="2.4" stroke-linecap="round"/>'
    )
    out["inspect-pdf"] = (
        doc_path(11, 8, 25, 31, 6) + lines(16, 20, (13, 10, 12, 8), 4.2)
        + f'<circle cx="39" cy="29" r="8.5" fill="#ffffff" fill-opacity=".82" stroke="{ACCENT}" stroke-width="2.6"/>'
        + f'<path d="M45.2 35.2L52 42" fill="none" stroke="{ACCENT}" stroke-width="3" stroke-linecap="round"/>'
        + f'<path d="M35.5 29h7M39 25.5v7" stroke="{ACCENT}" stroke-width="1.8" stroke-linecap="round"/>'
    )

    # Convert from PDF
    out["pdf-to-png"] = (
        doc_path(7, 10, 19, 27, 5) + lines(11, 18, (10, 8), 4)
        + arrow_right(28, 35, 25)
        + photo(38, 14, 19, 20, checker=True) + '<path d="M41 39h10" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>'
    )
    out["pdf-to-jpg"] = (
        doc_path(7, 10, 19, 27, 5) + lines(11, 18, (10, 8), 4)
        + arrow_right(28, 35, 25)
        + photo(38, 14, 19, 20) + '<path d="M41 39h10" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>'
    )
    out["pdf-to-text"] = (
        doc_path(8, 9, 20, 29, 5) + lines(12, 17, (11, 9, 10), 4.2)
        + arrow_right(30, 37, 25)
        + text_lines(41, 15, (14, 11, 15, 9, 12))
        + f'<path d="M42 41h4" stroke="{ACCENT}" stroke-width="2.4" stroke-linecap="round"/>'
    )
    out["pdf-to-docx"] = (
        doc_path(8, 10, 19, 28, 5) + lines(12, 18, (10, 8), 4)
        + arrow_right(29, 36, 25)
        + doc_path(39, 8, 19, 30, 5) + '<path d="M44 24l3 8 3-6 3 6 2.5-8" fill="none" stroke="' + ACCENT + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    )

    # Convert to PDF
    out["image-to-pdf"] = (
        photo(7, 14, 19, 20) + arrow_right(28, 35, 25)
        + doc_path(39, 8, 19, 31, 5) + lines(43, 19, (10, 8, 9), 4.2)
    )
    out["docx-to-pdf"] = (
        doc_path(7, 9, 19, 29, 5) + '<path d="M12 23l3 8 3-6 3 6 2.5-8" fill="none" stroke="' + ACCENT + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
        + arrow_right(28, 35, 25)
        + doc_path(39, 8, 19, 31, 5) + lines(43, 19, (10, 8, 9), 4.2)
    )
    out["pptx-to-pdf"] = (
        slide(7, 12, 20, 22) + arrow_right(29, 36, 25)
        + doc_path(40, 8, 18, 31, 5) + lines(44, 19, (9, 7, 8), 4.2)
    )
    out["txt-to-pdf"] = (
        text_lines(9, 14, (14, 11, 15, 9)) + arrow_right(28, 35, 25)
        + doc_path(39, 8, 19, 31, 5) + lines(43, 19, (10, 8, 9), 4.2)
    )

    # Security
    out["protect-pdf"] = (
        doc_path(10, 8, 25, 32, 6) + lines(15, 20, (13, 10, 12), 4.2)
        + f'<rect x="34" y="25" width="19" height="15" rx="4" fill="{ACCENT}" stroke="#fff" stroke-width="1.6"/>'
        + '<path d="M38.5 25v-4a5 5 0 0 1 10 0v4" fill="none" stroke="' + SILVER + '" stroke-width="2.8" stroke-linecap="round"/>'
        + '<circle cx="43.5" cy="31.5" r="2.1" fill="#fff"/><path d="M43.5 33v3" stroke="#fff" stroke-width="2" stroke-linecap="round"/>'
    )
    out["unlock-pdf"] = (
        doc_path(10, 8, 25, 32, 6) + lines(15, 20, (13, 10, 12), 4.2)
        + f'<rect x="35" y="25" width="18" height="14" rx="4" fill="{ACCENT}"/>'
        + '<path d="M39 25v-4a4.5 4.5 0 0 1 9 0" fill="none" stroke="' + SILVER + '" stroke-width="2.6" stroke-linecap="round"/>'
        + '<circle cx="44" cy="31" r="2" fill="#fff"/><path d="M44 32.5v3" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/>'
    )

    # Image
    out["jpg-to-png"] = (
        photo(7, 13, 20, 21) + '<text x="17" y="30" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="5.2" font-weight="800" fill="#0f172a">JPG</text>'
        + arrow_right(29, 36, 24)
        + photo(39, 13, 19, 21, checker=True)
    )
    out["png-to-jpg"] = (
        photo(7, 13, 20, 21, checker=True)
        + arrow_right(29, 36, 24)
        + photo(39, 13, 19, 21) + '<text x="48.5" y="30" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="5.2" font-weight="800" fill="#0f172a">JPG</text>'
    )
    out["webp-to-png"] = (
        photo(6, 13, 21, 21) + '<rect x="7.5" y="29" width="18" height="4" rx="2" fill="#0f172a"/><text x="16.5" y="32.2" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="3.4" font-weight="800" fill="#fff">WEBP</text>'
        + arrow_right(29, 36, 24)
        + photo(39, 13, 19, 21, checker=True)
    )
    out["image-to-webp"] = (
        photo(7, 13, 19, 21) + arrow_right(28, 35, 24)
        + photo(38, 13, 20, 21)
        + '<rect x="40" y="28.5" width="17" height="4.5" rx="2.25" fill="#0f172a"/><text x="48.5" y="32" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="3.4" font-weight="800" fill="#fff">WEBP</text>'
    )
    out["resize-image"] = (
        f'<rect x="13" y="10" width="38" height="30" rx="4" fill="{PAPER}" stroke="{INK}" stroke-width="2.2"/>'
        + f'<path d="M19 30l7-9 5 5 5-6 8 10" fill="none" stroke="{MUTED}" stroke-width="2" stroke-linejoin="round"/>'
        + f'<circle cx="42" cy="18" r="3" fill="{ACCENT}"/>'
        + f'<path d="M10 15V9h6M54 15V9h-6M10 35v6h6M54 35v6h-6" fill="none" stroke="{ACCENT}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'
        + f'<path d="M18 36l7-7M20 29h5v5M46 14l-7 7M41 21v-5h5" fill="none" stroke="{ACCENT}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'
    )

    # Office
    out["docx-to-text"] = (
        doc_path(8, 9, 21, 30, 6) + '<path d="M13 25l3.5 8 3.5-6 3.5 6L26 25" fill="none" stroke="' + ACCENT + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
        + arrow_right(30, 37, 25)
        + text_lines(42, 15, (13, 10, 14, 8, 11)) + f'<path d="M43 41h4" stroke="{ACCENT}" stroke-width="2.4" stroke-linecap="round"/>'
    )
    out["pptx-to-text"] = (
        slide(6, 12, 21, 22) + arrow_right(29, 36, 25)
        + text_lines(42, 15, (13, 10, 14, 8, 11)) + f'<path d="M43 41h4" stroke="{ACCENT}" stroke-width="2.4" stroke-linecap="round"/>'
    )
    out["txt-to-docx"] = (
        text_lines(8, 15, (16, 12, 17, 10, 14)) + arrow_right(28, 35, 25)
        + doc_path(39, 8, 19, 31, 5) + '<path d="M44 25l3 8 3-6 3 6 2.5-8" fill="none" stroke="' + ACCENT + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    )
    out["csv-to-xlsx"] = (
        text_lines(8, 15, (14, 11, 15, 9, 12))
        + arrow_right(28, 35, 25)
        + f'<rect x="39" y="11" width="19" height="25" rx="3" fill="{PAPER}" stroke="{INK}" stroke-width="2.2"/>'
        + f'<path d="M39 19h19M39 27h19M45.5 11v25M52 11v25" fill="none" stroke="{MUTED}" stroke-width="1.6"/>'
        + f'<rect x="39.7" y="11.7" width="17.6" height="6.6" rx="2" fill="{ACCENT}" opacity=".86"/>'
    )
    out["xlsx-to-csv"] = (
        f'<rect x="7" y="11" width="20" height="25" rx="3" fill="{PAPER}" stroke="{INK}" stroke-width="2.2"/>'
        + f'<path d="M7 19h20M7 27h20M14 11v25M20.5 11v25" fill="none" stroke="{MUTED}" stroke-width="1.6"/>'
        + f'<rect x="7.7" y="11.7" width="18.6" height="6.6" rx="2" fill="{ACCENT}" opacity=".86"/>'
        + arrow_right(29, 36, 25)
        + '<path d="M41 15l-2 4M44 20l-2 4M47 25l-2 4M50 30l-2 4" stroke="' + INK + '" stroke-width="2.2" stroke-linecap="round"/>'
        + text_lines(39, 16, (13, 10, 14, 9))
    )

    catalog = [
        ("merge-pdf", "PDF", "organize"),
        ("split-pdf", "ZIP", "organize"),
        ("extract-pdf-pages", "PDF", "organize"),
        ("rotate-pdf", "PDF", "organize"),
        ("add-page-numbers", "PDF", "organize"),
        ("compress-pdf", "PDF", "optimize"),
        ("summarize-pdf", "TXT", "optimize"),
        ("inspect-pdf", "TXT", "optimize"),
        ("pdf-to-png", "PNG", "convert-from-pdf"),
        ("pdf-to-jpg", "JPG", "convert-from-pdf"),
        ("pdf-to-text", "TXT", "convert-from-pdf"),
        ("pdf-to-docx", "DOCX", "convert-from-pdf"),
        ("image-to-pdf", "PDF", "convert-to-pdf"),
        ("docx-to-pdf", "PDF", "convert-to-pdf"),
        ("pptx-to-pdf", "PDF", "convert-to-pdf"),
        ("txt-to-pdf", "PDF", "convert-to-pdf"),
        ("protect-pdf", "PDF", "security"),
        ("unlock-pdf", "PDF", "security"),
        ("jpg-to-png", "PNG", "image"),
        ("png-to-jpg", "JPG", "image"),
        ("webp-to-png", "PNG", "image"),
        ("image-to-webp", "WEBP", "image"),
        ("resize-image", "PNG", "image"),
        ("docx-to-text", "TXT", "office"),
        ("pptx-to-text", "TXT", "office"),
        ("txt-to-docx", "DOCX", "office"),
        ("csv-to-xlsx", "XLSX", "office"),
        ("xlsx-to-csv", "CSV", "office"),
    ]
    return {
        key: cover(label, out[key], key.replace("-", " ").title(), category, index)
        for index, (key, label, category) in enumerate(catalog)
    }


def build_brand() -> dict[str, str]:
    mark_defs = """<defs>
    <linearGradient id="bg" x1="5" y1="3" x2="36" y2="38" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#334155"/><stop offset=".55" stop-color="#0f172a"/><stop offset="1" stop-color="#020617"/>
    </linearGradient>
    <linearGradient id="metal" x1="9" y1="6" x2="31" y2="34" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".48" stop-color="#dbe3ee"/><stop offset="1" stop-color="#93a1b3"/>
    </linearGradient>
  </defs>"""
    mark_inner = """<path d="M10.5 7.5h12l7 7v18h-19z" fill="none" stroke="url(#metal)" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M22.5 7.5v7h7" fill="none" stroke="url(#metal)" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="13" y="21" width="14" height="8" rx="2.2" fill="url(#metal)"/>
    <text x="20" y="27" text-anchor="middle" font-family="Inter, Arial, Helvetica, sans-serif" font-size="5.6" font-weight="800" letter-spacing=".15" fill="#0f172a">PDF</text>"""
    mark = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" role="img" aria-label="Fileora PDF tools">
  {mark_defs}
  <rect width="40" height="40" rx="11" fill="url(#bg)"/>
  <rect x=".75" y=".75" width="38.5" height="38.5" rx="10.25" fill="none" stroke="#cbd5e1" stroke-opacity=".34" stroke-width="1.5"/>
  {mark_inner}
</svg>
"""

    light_mark_defs = """<defs>
    <linearGradient id="bg" x1="5" y1="3" x2="36" y2="38" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffffff" stop-opacity=".22"/><stop offset=".55" stop-color="#e2e8f0" stop-opacity=".12"/><stop offset="1" stop-color="#64748b" stop-opacity=".18"/>
    </linearGradient>
    <linearGradient id="metal" x1="9" y1="6" x2="31" y2="34" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#e2e8f0"/><stop offset="1" stop-color="#94a3b8"/>
    </linearGradient>
  </defs>"""

    def lockup(prefix: str, word_fill: str, badge_fill: str, badge_stroke: str, badge_text: str, light: bool = False) -> str:
        defs = light_mark_defs if light else mark_defs
        # Scaled mark at 24px, positioned at (2, 3).
        body = f"""<g transform="translate(2 3) scale(.6)">
    <rect width="40" height="40" rx="11" fill="url(#bg)"/>
    <rect x=".75" y=".75" width="38.5" height="38.5" rx="10.25" fill="none" stroke="#cbd5e1" stroke-opacity=".4" stroke-width="1.8"/>
    {mark_inner}
  </g>
  <text x="33" y="21.4" font-family="Inter, 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="19" font-weight="700" letter-spacing="-.7" fill="{word_fill}">Fileora</text>
  <rect x="102" y="9.5" width="32" height="14" rx="7" fill="{badge_fill}" stroke="{badge_stroke}" stroke-width="1"/>
  <text x="118" y="19.2" text-anchor="middle" font-family="Inter, Arial, Helvetica, sans-serif" font-size="7.4" font-weight="800" letter-spacing=".55" fill="{badge_text}">PDF</text>"""
        return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 30" role="img" aria-label="Fileora PDF tools">
  {defs}
  {body}
</svg>
"""

    dark = lockup("dark", "#0f172a", "#f1f5f9", "#cbd5e1", "#0f172a", light=False)
    light = lockup("light", "#ffffff", "rgba(255,255,255,.12)", "rgba(226,232,240,.36)", "#ffffff", light=True)

    favicon = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" role="img" aria-label="Fileora PDF tools">
  {mark_defs}
  <rect width="32" height="32" rx="9" fill="url(#bg)"/>
  <rect x=".6" y=".6" width="30.8" height="30.8" rx="8.4" fill="none" stroke="#cbd5e1" stroke-opacity=".34" stroke-width="1.2"/>
  <g transform="translate(1.6 1.6) scale(.72)">
    {mark_inner}
  </g>
</svg>
"""

    app_icon = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192" role="img" aria-label="Fileora PDF tools">
  <defs>
    <linearGradient id="bg" x1="24" y1="16" x2="172" y2="182" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#334155"/><stop offset=".55" stop-color="#0f172a"/><stop offset="1" stop-color="#020617"/>
    </linearGradient>
    <linearGradient id="metal" x1="44" y1="30" x2="148" y2="164" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".48" stop-color="#dbe3ee"/><stop offset="1" stop-color="#93a1b3"/>
    </linearGradient>
  </defs>
  <rect width="192" height="192" rx="48" fill="url(#bg)"/>
  <rect x="3.5" y="3.5" width="185" height="185" rx="44.5" fill="none" stroke="#cbd5e1" stroke-opacity=".32" stroke-width="7"/>
  <g transform="translate(17 15) scale(3.95)">
    <path d="M10.5 7.5h12l7 7v18h-19z" fill="none" stroke="url(#metal)" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M22.5 7.5v7h7" fill="none" stroke="url(#metal)" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="13" y="21" width="14" height="8" rx="2.2" fill="url(#metal)"/>
    <text x="20" y="27" text-anchor="middle" font-family="Inter, Arial, Helvetica, sans-serif" font-size="5.6" font-weight="800" letter-spacing=".15" fill="#0f172a">PDF</text>
  </g>
</svg>
"""
    return {
        "logo-mark.svg": mark,
        "logo-dark.svg": dark,
        "logo-light.svg": light,
        "favicon.svg": favicon,
        "app-icon.svg": app_icon,
    }


def main() -> None:
    TOOLS.mkdir(parents=True, exist_ok=True)
    for name, svg in build_brand().items():
        (ASSETS / name).write_text(svg, encoding="utf-8")
    tools = build_tools()
    for name, svg in tools.items():
        (TOOLS / f"{name}.svg").write_text(svg, encoding="utf-8")
    print(f"Wrote {len(tools)} tool logos and 5 brand assets.")


if __name__ == "__main__":
    main()

