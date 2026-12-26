#!/usr/bin/env python3
import sys
with open(r'C:\fileora\fileora/static/css/app.css', 'r') as f:
    content = f.read()
keywords = ['Dashboard UI Enhancements', 'dash-plan-pill', 'dash-spotlight__title',
            'dash-stat .stat-card__value', 'dashboard-tab.is-active', 'dash-content']
found = 0
for kw in keywords:
    if kw in content:
        print('Found:', kw)
        found += 1
    else:
        print('NOT found:', kw)
print('Total:', found, '/6')