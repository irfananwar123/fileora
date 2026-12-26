import re, glob
svgs = glob.glob(r'C:\fileora\fileora\static\assets\tools\*.svg')
for svg_path in sorted(svgs)[:10]:
    print('===', svg_path.split('\\')[-1], '===')
    with open(svg_path) as f:
        content = f.read()
    m = re.search(r'<text x="64" y="320"', content)
    print('  text x=64 y=320:', m is not None)
    m2 = re.search(r'width="1200" height="750"', content)
    print('  width/height:', m2 is not None)
    m3 = re.search(r'viewBox="0 0 1200 750"', content)
    print('  viewBox:', m3 is not None)
    m4 = re.search(r'<linearGradient id="bg"', content)
    print('  linearGradient bg:', m4 is not None)
    m5 = re.search(r'fill="url\(#bg"', content)
    print('  fill url #bg:', m5 is not None)
    print()
