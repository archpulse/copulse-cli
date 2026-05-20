const fs = require('fs');
const path = require('path');

const mappings = {
  '\uf0f1': '🔍', // 🔍
  '\uf135': '🚀', // 🚀
  '\uf132': '🛡️', // 🛡️
  '\uf0ac': '🌐', // 🌐
  '\uf0e7': '⚡', // ⚡
  '\uf002': '🔍', // 🔍
  '\uf091': '🏆', // 🏆
  '\uf1ad': '🏛️', // 🏛️
  '\uf0eb': '💡', // 💡
  '\uf021': '🔄', // 🔄
  '\uf0b1': '📦', // 📦
  '\uf0ad': '🛠️', // 🛠️
  '\uf1fc': '🎨', // 🎨
  '\uf15c': '📄', // 📄
  '\uf0ea': '📋', // 📋
  '\uf1e6': '🔌', // 🔌
  '\uf02d': '📘', // 📘
  '\uf085': '🤖', // 🤖
  '\uf1b2': '💻', // 💻
  '\uf2b5': '🤝', // 🤝
  '\uf0f6': '📄', // 📄
  '\uf005': '⭐', // ⭐
};

function processFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  let content = fs.readFileSync(filePath, 'utf8');
  let hasChanges = false;
  
  for (const [pua, emoji] of Object.entries(mappings)) {
    if (content.includes(pua)) {
      content = content.split(pua).join(emoji);
      hasChanges = true;
    }
  }
  
  if (hasChanges) {
    fs.writeFileSync(filePath, content, 'utf8');
    console.log(`Updated: ${path.relative(path.resolve(__dirname, '..'), filePath)}`);
  }
}

function walkDir(dir) {
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      if (file !== 'node_modules' && file !== '.git' && file !== 'dist') {
        walkDir(fullPath);
      }
    } else {
      const ext = path.extname(file);
      if (ext === '.md' || ext === '.ts' || ext === '.json' || ext === '.js') {
        processFile(fullPath);
      }
    }
  }
}

const rootDir = path.resolve(__dirname, '..');
walkDir(rootDir);
console.log('Unicode emoji clean up completed successfully.');
