const fs = require('fs');
const path = require('path');

const readmePath = path.resolve(__dirname, '../README.md');
const content = fs.readFileSync(readmePath, 'utf8');

const puaChars = new Set();
for (let i = 0; i < content.length; i++) {
  const code = content.charCodeAt(i);
  // PUA range: U+E000 to U+F8FF
  if (code >= 0xe000 && code <= 0xf8ff) {
    puaChars.add(content[i]);
  }
}

console.log('Unusual Unicode chars found in README.md:');
for (const char of puaChars) {
  console.log(`${char} (code: \\u${char.charCodeAt(0).toString(16)})`);
}
