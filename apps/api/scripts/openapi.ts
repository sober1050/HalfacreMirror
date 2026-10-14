import { format, resolveConfig } from 'prettier';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile } from 'node:fs/promises';
import { openApiDocument } from '../src/platform/http/contracts.js';
const target = new URL('../openapi.json', import.meta.url);
const source = await format(JSON.stringify(openApiDocument()), {
  ...(await resolveConfig(fileURLToPath(target))),
  parser: 'json',
});
if (process.argv.includes('--check')) {
  if ((await readFile(target, 'utf8')) !== source) throw new Error('OPENAPI_OUT_OF_DATE');
} else await writeFile(target, source);
