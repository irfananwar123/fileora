#!/usr/bin/env python3
with open(r"C:\fileora\web/components/workspace/ToolWorkspace.tsx", "r") as f:
    content = f.read()

# Replace the problematic section - wrap text in JSX expression braces
old = '''{account ? (
                          <strong>Encrypted processing.</strong> Sign in to enable secure cloud processing.
                        ) : (
                          <a href="/login">Sign in</a>
                        )}{" "}\n                        first - nothing is sent until you do.'''

new = '''{account ? (
                          <strong>Encrypted processing.</strong>{" Sign in to enable secure cloud processing."}
                        ) : (
                          <a href="/login">Sign in</a>
                        )}{" "}\n                        first - nothing is sent until you do.'''

if old in content:
    content = content.replace(old, new)
    with open(r"C:\fileora\web/components/workspace/ToolWorkspace.tsx", "w") as f:
        f.write(content)
    print("Replaced successfully - wrapped text in JSX expression braces")
else:
    print("Old string not found")
    # Show what's actually there
    lines = content.split("\n")
    for i in range(776, 792):
        if i < len(lines):
            print(f"{i+1}: {lines[i][:120]}")