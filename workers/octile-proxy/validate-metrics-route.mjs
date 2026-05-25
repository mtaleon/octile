import { readFile } from 'fs/promises';
import path from 'path';

const filePath = path.resolve('./workers/octile-proxy/index.js');
const content = await readFile(filePath, 'utf8');

const checks = [
  {
    name: 'handleMetrics uses finalizeResponse',
    ok: /return\s+finalizeResponse\(ctx,\s+new\s+Response\(JSON\.stringify\(metrics\),/s.test(content),
  },
  {
    name: 'pushMetricsIfConfigured posts to METRICS_PUSH_URL',
    ok: /fetch\(env\.METRICS_PUSH_URL,/s.test(content),
  },
  {
    name: 'handleMetrics validates METRICS_SECRET',
    ok: /if \(!secret \|\| secret !== provided\)\s*\{\s*return errorResponse\(ctx, 403, "Forbidden"\);/s.test(content),
  },
];

const failures = checks.filter((check) => !check.ok);
if (failures.length === 0) {
  console.log('OK: metrics route checks passed.');
  process.exit(0);
}

console.error('ERROR: metrics route checks failed:');
for (const { name } of failures) {
  console.error(`- ${name}`);
}
process.exit(1);
