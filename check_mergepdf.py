import re
with open(r'C:\fileora\fileora\static\assets\tools\merge-pdf.svg') as f:
    content = f.read()
print('has text x=64 y=320:', bool(re.search(r'<text x="64" y="320"', content)))
print('has width 1200 height 750:', bool(re.search(r'width="1200" height="750"', content)))
print('has viewBox 0 0 1200 750:', bool(re.search(r'viewBox="0 0 1200 750"', content)))
print('has fill url #bg:', bool(re.search(r'fill="url\(#bg"', content)))
print()
# find all text elements
texts = re.findall(r'<text[^>]*>.*?</text>', content)
for i, t in enumerate(texts[:10]):
    print(f'Text element {i}:', t[:120])
