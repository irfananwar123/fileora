import re, glob
svgs = glob.glob(r'C:\fileora\fileora\static\assets\tools\*.svg')
issues = []
for svg_path in sorted(svgs):
    tool_id = svg_path.split('\\')[-1].replace('.svg', '')
    with open(svg_path, encoding='utf-8') as f:
        content = f.read()
    has_text_64_320 = bool(re.search(r'<text x="64" y="320"', content))
    has_width_1200 = bool(re.search(r'width="1200" height="750"', content))
    has_viewbox = bool(re.search(r'viewBox="0 0 1200 750"', content))
    has_fill_bg = bool(re.search(r'fill="url\(#bg"', content))
    forbidden_colors = ['#a3e635', '#22c55e', '#16a34a', '#15803d']
    has_forbidden = any(re.search(re.escape(c), content.lower()) for c in forbidden_colors)
    title_text = re.search(r'<text x="[^"]*" y="700"[^>]*>([^<]+)</text>', content)
    subtitle_text = re.search(r'<text x="[^"]*" y="735"[^>]*>([^<]+)</text>', content)
    
    issue = []
    if not has_text_64_320:
        issue.append('missing text x=64 y=320')
    if not has_width_1200:
        issue.append('missing width/height')
    if not has_viewbox:
        issue.append('missing viewBox')
    if not has_fill_bg:
        issue.append('missing fill url #bg')
    if has_forbidden:
        issue.append('forbidden hex colors')
    if title_text:
        issue.append(f'old title position at y=700: {title_text.group(1)[:30]}')
    if subtitle_text:
        issue.append(f'old subtitle position at y=735: {subtitle_text.group(1)[:30]}')
    
    if issue:
        issues.append((tool_id, issue))

print(f'Total SVGs: {len(svgs)}')
print(f'SVGs with issues: {len(issues)}')
print()
for tool_id, issue_list in issues:
    print(f'=== {tool_id} ===')
    for issue in issue_list:
        print(f'  - {issue}')
print()
print('Done.')
