/**
 * Render a sample ditto curriculum book PDF without a database.
 * Usage (from backend/, after npm install):
 *   node utils/sampleCurriculumBookPdf.js [output.pdf]
 * Default output: ./sample_curriculum_book.pdf
 */
import fs from 'fs';
import puppeteer from 'puppeteer';
import {
  buildCurriculumBookHtml,
  buildSampleCurriculumBookData,
  validateCurriculumBookData,
  curriculumBookFooterTemplate,
} from './curriculumBookHtml.js';

const data = buildSampleCurriculumBookData();
const validation = validateCurriculumBookData(data);
console.log(`Validation: ${validation.errors.length} error(s), ${validation.warnings.length} warning(s)`);
for (const e of validation.errors) console.log('  ERROR:', e);
for (const w of validation.warnings) console.log('  warn :', w);

const out = process.argv[2] || 'sample_curriculum_book.pdf';
const browser = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
});
try {
  const page = await browser.newPage();
  await page.setContent(buildCurriculumBookHtml(data), { waitUntil: 'networkidle0' });
  const pdf = await page.pdf({
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: curriculumBookFooterTemplate(data),
    margin: { top: '18mm', right: '18mm', bottom: '18mm', left: '18mm' },
  });
  fs.writeFileSync(out, pdf);
  console.log(`Wrote ${out} (${pdf.length} bytes)`);
} finally {
  await browser.close().catch(() => {});
}
