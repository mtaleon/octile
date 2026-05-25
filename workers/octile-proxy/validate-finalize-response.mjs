import { readFile } from 'fs/promises';
import path from 'path';

const filePath = path.resolve('./workers/octile-proxy/index.js');
const content = await readFile(filePath, 'utf8');

const regex = /^\s*return\s+(?:new\s+)?Response\(/;
const lines = content.split(/\r?\n/);
let inFinalizeResponse = false;
let braceDepth = 0;
const directResponseLines = [];

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];

  if (!inFinalizeResponse && /^\s*function\s+finalizeResponse\s*\(/.test(line)) {
    inFinalizeResponse = true;
    braceDepth = 0;
  }

  if (inFinalizeResponse) {
    braceDepth += (line.match(/{/g) || []).length;
    braceDepth -= (line.match(/}/g) || []).length;
    if (braceDepth === 0 && line.includes('}')) {
      inFinalizeResponse = false;
    }
  }

  if (!inFinalizeResponse && regex.test(line)) {
    directResponseLines.push({ lineNumber: i + 1, text: line.trim() });
  }
}

if (directResponseLines.length === 0) {
  console.log('OK: no direct return Response(...) lines found outside finalizeResponse in workers/octile-proxy/index.js');
  process.exit(0);
}

console.error('ERROR: direct return Response(...) lines found outside finalizeResponse in workers/octile-proxy/index.js:');
for (const { lineNumber, text } of directResponseLines) {
  console.error(`${lineNumber}: ${text}`);
}
process.exit(1);
