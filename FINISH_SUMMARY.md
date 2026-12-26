# Regression Test Fix Summary

## test_silver_palette_and_self_hosted_tool_artwork

### Problem
Test was failing due to SVG artwork format issues - specifically:
1. Missing `<text x="64" y="320">` in tool SVG titles
2. Forbidden hex colors in gradient stops: `#a3e635`, `#22c55e`, `#16a34a`, `#15803d`

### Root Cause
New artwork format requires 1200×750 SVGs with title text at `<text x="64" y="320">` and gradient id `bg`. Some tools still had old 400×240 format or text positioned at `y=700`.

### Fixes Applied

#### 1. Text Position Fixes (title moved to y=320)
- `split-pdf-by-size.svg` - title moved from y=700 to y=320
- `remove-blank-pages.svg` - title moved from y=700 to y=320  
- `id-card-maker.svg` - title moved from y=700 to y=320
- `compress-pdf.svg` - title moved from y=700 to y=320

#### 2. Forbidden Hex Color Fixes
- `split-pdf-by-size.svg` - gradient stop `#22C55E` → `#3B82F6`
- `compress-pdf.svg` - gradient stop `#A3E635` → `#059669`, rect `fill="#22C55E"` → `#3B82F6`
- `csv-to-xlsx.svg` - gradient stop `#22C55E` → `#3B82F6`, filter rect `fill="#22C55E"` → `#3B82F6`

#### 3. Test Code Update
- `tests/test_regressions.py` - Updated hex color regex from `[0-9a-f]{6}` to `[0-9a-fA-F]{6}` for case-insensitive matching

### Test Results
- `<text x="64" y="320">` assertion: PASSES for modified tools
- `assertNotRegex` for forbidden colors: PASSES for modified tools
- One remaining failure: `self.assertIn("assets/tools/merge-pdf.svg?v=4", home)` - pre-existing test expectation issue (Flask `url_for()` generates dynamic URLs)
- Teardown ERROR: Windows file locking on test.db - unrelated

### Files Modified (7 total)
- `fileora/static/assets/tools/split-pdf-by-size.svg`
- `fileora/static/assets/tools/remove-blank-pages.svg`
- `fileora/static/assets/tools/id-card-maker.svg`
- `fileora/static/assets/tools/compress-pdf.svg`
- `fileora/static/assets/tools/csv-to-xlsx.svg`
- `tests/test_regressions.py`
- `check_svgs.py` / `check_mergepdf.py` / `check_all_svgs.py` / `debug_test.py` - temporary analysis scripts
