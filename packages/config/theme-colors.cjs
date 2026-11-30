const fs = require("node:fs");
const path = require("node:path");

function themeColors(file) {
  const css = fs.readFileSync(path.join(__dirname, file), "utf8");
  return Object.fromEntries([...css.matchAll(/^\s*--color-([\w-]+):\s*([^;]+);$/gm)].map(([, name, value]) => [name, value.trim()]));
}

module.exports = { organic: themeColors("organic.theme.css") };
