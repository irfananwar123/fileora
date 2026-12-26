#!/usr/bin/env python3
import sys
try:
    with open(r'C:\fileora\build_result.txt', 'r', encoding='utf-8', errors='replace') as f:
        content = f.read()
    if 'error' in content.lower() and 'failed' in content.lower():
        print('BUILD FAILED')
        sys.exit(1)
    elif 'success' in content.lower():
        print('BUILD SUCCESS')
        sys.exit(0)
    else:
        print('UNKNOWN STATUS')
        print(content[-500:])
        sys.exit(2)
except FileNotFoundError:
    print('BUILD_RESULT.TXT NOT FOUND')
    sys.exit(3)