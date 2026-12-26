import re, sys
sys.path.insert(0, r'C:\fileora')
from pathlib import Path
from fileora import create_app
from fileora.config import DevelopmentConfig

tmp = Path(r'C:\fileora\tmp_test')
tmp.mkdir(exist_ok=True)
base = tmp

class TestConfig(DevelopmentConfig):
    TESTING = True
    SECRET_KEY = "test-secret"
    FILEORA_ENV = "development"
    DATABASE = str(base / "test.db")
    FILEORA_UPLOAD_ROOT = str(base / "files")
    DATABASE_URL = ""
    DB_SSLMODE = ""
    DB_POOL_MIN = 1
    DB_POOL_MAX = 3
    DB_POOL_TIMEOUT = 1
    PROXY_COUNT = 0
    JOB_WORKERS = 2
    JOB_POLL_SECONDS = 0.2
    MAX_PENDING_JOBS = 50

app = create_app(TestConfig)
client = app.test_client()

# Simulate what the test does
assets = Path(app.root_path) / "static" / "assets"

# Check merge-pdf specifically
logo = assets / "tools" / "merge-pdf.svg"
artwork = logo.read_text(encoding="utf-8")

print("=== merge-pdf.svg checks ===")
print('has <svg>:', "<svg" in artwork)
print('has width="1200" height="750":', 'width="1200" height="750"' in artwork)
print('has viewBox="0 0 1200 750":', 'viewBox="0 0 1200 750"' in artwork)
print('has fill="url(#bg)":', 'fill="url(#bg)"' in artwork)
print('has <text x="64" y="320":', '<text x="64" y="320"' in artwork)
print()
# Show the relevant parts
for pattern, label in [
    ('<svg', '<svg'),
    ('width="1200" height="750"', 'width/height'),
    ('viewBox="0 0 1200 750"', 'viewBox'),
    ('fill="url(#bg)"', 'fill url bg'),
    ('<text x="64" y="320"', 'text x=64 y=320'),
]:
    m = re.search(pattern, artwork)
    print(f'  re.search({label}): {m is not None}')

# Also check lowercase
artwork_lower = artwork.lower()
print()
print("lowercase checks:")
print('  fill="url(#bg)" in lowercase:', 'fill="url(#bg)"' in artwork_lower)
print('  <text x="64" y="320" in lowercase:', '<text x="64" y="320"' in artwork_lower)

# Show the actual text element
text_match = re.search(r'<text x="64" y="320"[^>]*>', artwork)
if text_match:
    print(f'\nFound text element: {text_match.group()[:80]}')
else:
    print('\nNO text element found with regex')

print(f'\nTotal artwork length: {len(artwork)}')
print(f'Artwork first 500 chars:\n{artwork[:500]}')
