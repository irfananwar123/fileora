const fs = require('fs');
const content = fs.readFileSync('C:\\fileora\\web\\components\\workspace\\ToolWorkspace.tsx', 'utf-8');
console.log('=== FULL FILE CONTENT ===');
console.log(content);
console.log('=== END FILE ===');
console.log('Total length:', content.length);