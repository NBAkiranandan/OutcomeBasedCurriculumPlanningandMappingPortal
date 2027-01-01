/**
 * Ditto Aditya R24 curriculum-book HTML builder (pure, no DB / no Puppeteer).
 *
 * buildCurriculumBookHtml(data) renders, in template order:
 *   Cover -> Department page -> Credit Division Category-wise (+FC/IC/AC legend)
 *   -> category tables (MCC/MDC/AEC/SEC/VAC/SI/PROJ/MC) -> minor-stream tables
 *   -> University Open Electives by theme (with Offered-to column)
 *   -> FC/IC/AC course lists -> abbreviation legend
 *   -> Suggestive Semester-wise Curriculum I-VIII -> per-course syllabus pages.
 * The only footer (added by Puppeteer, see curriculumBookFooterTemplate) is
 *   "B.Tech (CSE) Curriculum-2024    Page X of Y"  (label derived from data).
 * There is deliberately NO portal header / logo / extra footer text.
 *
 * `data` shape (all fields optional except courses for a useful book):
 * {
 *   program:    { name, code, degreeTitle, degreeShort, totalCredits, address,
 *                 applicableAY, footerLabel, ugPrograms[], minorDegrees[],
 *                 minorStreams[{name,note}], creditDivision[], abbreviations[] },
 *   department: { name, code },
 *   regulation: { code, academicYear, applicableAY, semesterCount, address,
 *                 minorDegrees[], minorStreams[], creditDivision[], abbreviations[] },
 *   categories: [{ code, name, ugc, credits, order }],
 *   creditDivision: [{ code, name, ugc, credits, order }],
 *   courses:    [ course ],              // program courses (+ UEC-category rows)
 *   minorStreams: [{ name, note, order, courses: [course] }],
 *   abbreviations: [{ code, title, level|group, order }],
 * }
 * A `course` may be a DB CourseVersion (courseId:{code,title,keyword},
 * credits:{L,T,P,C}, cieSee:{cieMaxMarks,seeMaxMarks}, courseOutcomes,
 * coPoMappings, coPsoMappings, syllabusUnits, textbooks, referenceMaterials,
 * onlineResources, offeredFor, prerequisites) or a flat object
 * (code, title, commonTo[], prerequisiteShortCode, offeredTo[], uecTheme,
 * abbreviation, totalHours, additionalPractice[], practice[], units[]...).
 * Ordering: order/categoryOrder/semesterOrder/syllabusOrder/streamOrder when
 * present, otherwise semester + code (curated order wins over alphabetical).
 */

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

export const DEFAULT_ADDRESS = 'Aditya Nagar, ADB Road, Surampalem - 533 437';
export const DEFAULT_TOTAL_CREDITS = 160;

// Template (R24 pp.3-7) category order + UGC column defaults.
export const TEMPLATE_CATEGORIES = [
  { code: 'MCC', name: 'Major Core Courses (MCC)', ugc: '80', order: 1 },
  { code: 'MSC/UEC', name: 'Minor Stream Courses (MSC)\n(or)\nUniversity Open Elective Courses (UEC)', ugc: '32', order: 2 },
  { code: 'MDC', name: 'Multidisciplinary Courses (MDC)', ugc: '9', order: 3 },
  { code: 'AEC', name: 'Ability Enhancement Courses (AEC)', ugc: '8', order: 4 },
  { code: 'SEC', name: 'Skill Enhancement Courses (SEC)', ugc: '9', order: 5 },
  { code: 'VAC', name: 'Value Added Courses (VAC)', ugc: '6-8', order: 6 },
  { code: 'SI', name: 'Summer Internships (SI)', ugc: '2-4', order: 7 },
  { code: 'PROJ', name: 'Full Semester Internship (PROJ)', ugc: '12', order: 8 },
  { code: 'MC', name: 'Mandatory Courses (MC)', ugc: '-', order: 9 },
];
// Categories that get their own course table (MSC/UEC are rendered as
// minor-stream tables + UEC-by-theme tables instead, as in the template).
const TABLE_CATEGORY_ORDER = ['MCC', 'MDC', 'AEC', 'SEC', 'VAC', 'SI', 'PROJ', 'MC'];
// Template rows assessed 100 / - / 100 by default (no SEE).
const NO_SEE_CATEGORIES = new Set(['AEC', 'VAC', 'SI', 'MC']);

export const escHtml = (value) => {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
};

/** Minimal guard for editor-stored unit HTML (not a full sanitizer). */
export const stripUnsafeHtml = (value) => {
  if (value == null) return '';
  return String(value)
    .replace(/<(script|iframe|object|embed|form|link|meta|base)[\s\S]*?(?:<\/\1\s*>|\/>|>)/gi, '')
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, '')
    .replace(/\s(href|src)\s*=\s*"(?:javascript|data:text\/html):[^"]*"/gi, ' $1="#"')
    .replace(/\s(href|src)\s*=\s*'(?:javascript|data:text\/html):[^']*'/gi, " $1='#'");
};

const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const has = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined && obj[key] !== '';
const strList = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v])
  .map((x) => (typeof x === 'string' ? x : x?.name || x?.title || x?.code || ''))
  .map((s) => String(s).trim()).filter(Boolean);
const orderOf = (obj, keys) => {
  for (const k of keys) if (has(obj, k) && Number.isFinite(Number(obj[k])) && Number(obj[k]) !== 0) return Number(obj[k]);
  return null;
};
const byOrderThen = (keys, fallback) => (a, b) => {
  const oa = orderOf(a, keys); const ob = orderOf(b, keys);
  if (oa != null && ob != null && oa !== ob) return oa - ob;
  if (oa != null && ob == null) return -1;
  if (oa == null && ob != null) return 1;
  return fallback(a, b);
};
const bySemesterCode = (a, b) =>
  (num(a.semester, 99) - num(b.semester, 99)) || String(a.code).localeCompare(String(b.code));

export const levelCodeOf = (course = {}) => {
  const raw = `${course.levelCode || course.courseLevel || course.knowledgeLevel || course.level || ''}`.toLowerCase();
  if (raw.includes('advanced') || /(^|[\s\-/])ac$/.test(raw) || raw === 'ac') return 'AC';
  if (raw.includes('intermediate') || /(^|[\s\-/])ic$/.test(raw) || raw === 'ic') return 'IC';
  if (raw.includes('foundation') || /(^|[\s\-/])fc$/.test(raw) || raw === 'fc') return 'FC';
  return 'FC';
};

/**
 * CIE/SEE/Total for a course. Template: 50/50/100, or 100/-/100 where there
 * is no SEE. Explicit stored values win; the legacy model default pair
 * 40/60 is treated as "unset" (it was the old schema default, never template).
 */
export const cieSeeOf = (course = {}) => {
  const cs = course.cieSee || {};
  let cie = has(cs, 'cieMaxMarks') ? cs.cieMaxMarks : has(cs, 'cie') ? cs.cie : course.cie;
  let see = has(cs, 'seeMaxMarks') ? cs.seeMaxMarks : has(cs, 'see') ? cs.see : course.see;
  if (Number(cie) === 40 && Number(see) === 60) { cie = undefined; see = undefined; }
  const noSee = see === null || see === '-' || Number(see) === 0 && (has(cs, 'seeMaxMarks') || has(cs, 'see') || has(course, 'see'));
  if (noSee) {
    const c = cie == null || cie === '' ? 100 : num(cie, 100);
    return { cie: c, see: '-', total: c };
  }
  if (cie == null || cie === '') {
    if (NO_SEE_CATEGORIES.has(String(course.category || '').toUpperCase())) {
      return { cie: 100, see: '-', total: 100 };
    }
    cie = 50;
  }
  if (see == null || see === '') see = 50;
  return { cie: num(cie), see: num(see), total: num(cie) + num(see) };
};

/** Total contact hours: stored totalHours wins, else L + T + 2P (template). */
export const totalHoursOf = (course = {}) => {
  if (has(course, 'totalHours') && num(course.totalHours) > 0) return num(course.totalHours);
  const c = course.credits || {};
  return num(c.L) + num(c.T) + 2 * num(c.P);
};

const mapToObject = (m) => (m instanceof Map ? Object.fromEntries(m.entries()) : m || {});
const mappingValue = (mapping, key) => {
  const v = Number(mapToObject(mapping)[key] || 0);
  return Number.isFinite(v) && v > 0 ? String(v) : '';
};

/** Normalize DB CourseVersion or flat course into one render shape. */
export const normalizeCourse = (raw = {}) => {
  const courseDoc = raw.courseId && typeof raw.courseId === 'object' ? raw.courseId : {};
  const credits = raw.credits || {};
  const units = (raw.syllabusUnits || raw.units || []).map((u, i) => ({
    unitNumber: num(u.unitNumber, i + 1),
    title: u.title || '',
    topics: Array.isArray(u.topics) ? u.topics.filter(Boolean).join(', ') : (u.topicsText || u.topics || ''),
    description: u.description || '',
    practice: strList(u.practice || u.practicals || []),
    html: u.htmlContent || u.richTextContent || '',
    order: u.order,
  })).sort(byOrderThen(['order'], (a, b) => a.unitNumber - b.unitNumber));
  const practice = [
    ...strList(raw.practice || []),
    ...(raw.labPracticals || []).map((p) => (typeof p === 'string' ? p : [p.title, p.description].filter(Boolean).join(' - '))).filter(Boolean),
  ];
  return {
    code: raw.code || courseDoc.code || '-',
    title: raw.title || courseDoc.title || '-',
    category: String(raw.category || 'MCC').toUpperCase(),
    level: levelCodeOf(raw),
    semester: raw.semester == null ? null : num(raw.semester),
    credits: { L: num(credits.L), T: num(credits.T), P: num(credits.P), C: num(credits.C) },
    cieSee: cieSeeOf(raw),
    commonTo: strList(raw.commonTo?.length ? raw.commonTo : raw.offeredFor || []),
    prerequisite: raw.prerequisiteShortCode || raw.prerequisite ||
      (Array.isArray(raw.prerequisites) && raw.prerequisites.length ? raw.prerequisites.join(', ') : '-'),
    offeredTo: strList(raw.offeredTo || []),
    uecTheme: raw.uecTheme || raw.theme || '',
    abbreviation: raw.abbreviation || courseDoc.keyword || raw.keyword || '',
    totalHours: totalHoursOf(raw),
    outcomes: (raw.courseOutcomes || raw.outcomes || []).map((co, i) => ({
      coCode: co.coCode || `CO${i + 1}`,
      description: co.description || co.text || '',
    })),
    coPoMappings: raw.coPoMappings || [],
    coPsoMappings: raw.coPsoMappings || [],
    enableCOPO: raw.enableCOPO !== false,
    enableCOPSO: raw.enableCOPSO !== false,
    units,
    practice,
    additionalPractice: strList(raw.additionalPractice || []),
    textbooks: raw.textbooks || [],
    referenceMaterials: raw.referenceMaterials || raw.referenceBooks || [],
    onlineResources: raw.onlineResources || raw.webLinks || [],
    order: raw.order, categoryOrder: raw.categoryOrder,
    semesterOrder: raw.semesterOrder, syllabusOrder: raw.syllabusOrder,
    streamOrder: raw.streamOrder,
    _raw: raw,
  };
};

const regulationYear = (data) => {
  const ay = String(data.regulation?.academicYear || '');
  if (/^\d{4}$/.test(ay)) return ay;
  const m = String(data.regulation?.code || '').match(/(\d{2})\s*$/);
  if (m) return `20${m[1]}`;
  const ayMatch = String(data.program?.applicableAY || data.regulation?.applicableAY || '').match(/(\d{4})/);
  return ayMatch ? ayMatch[1] : '2024';
};

export const footerLabelOf = (data = {}) => {
  if (data.footerLabel || data.program?.footerLabel) return data.footerLabel || data.program.footerLabel;
  const degreeShort = data.program?.degreeShort || 'B.Tech';
  const deptCode = data.department?.code || 'CSE';
  return `${degreeShort} (${deptCode}) Curriculum-${regulationYear(data)}`;
};

/** Puppeteer footerTemplate: the ONLY footer, template wording. */
export const curriculumBookFooterTemplate = (data = {}) => `
  <div style="font-family:'Times New Roman',Times,serif;font-size:10pt;width:100%;
       padding:0 18mm;box-sizing:border-box;display:flex;justify-content:space-between;color:#000;">
    <span>${escHtml(footerLabelOf(data))}</span>
    <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
  </div>`;

const applicableAYOf = (data) =>
  data.regulation?.applicableAY || data.program?.applicableAY ||
  (data.regulation?.academicYear ? `${data.regulation.academicYear}-${String(num(data.regulation.academicYear) + 1).slice(2)}` : '2024-25');

const mergeBookMeta = (data) => {
  const pick = (key) => {
    const r = data.regulation?.[key]; const p = data.program?.[key];
    return (Array.isArray(r) && r.length ? r : null) || (Array.isArray(p) && p.length ? p : null) || data[key] || [];
  };
  return {
    minorDegrees: pick('minorDegrees'),
    minorStreamOfferings: pick('minorStreams'),
    creditDivision: pick('creditDivision'),
    abbreviations: pick('abbreviations'),
    ugPrograms: data.program?.ugPrograms || data.ugPrograms || [],
    address: data.regulation?.address || data.program?.address || data.address || DEFAULT_ADDRESS,
    totalCredits: num(data.program?.totalCredits, DEFAULT_TOTAL_CREDITS) || DEFAULT_TOTAL_CREDITS,
  };
};

const categoryRowsOf = (data, meta, programCourses) => {
  const totals = {};
  for (const c of programCourses) totals[c.category] = (totals[c.category] || 0) + c.credits.C;
  const supplied = (meta.creditDivision.length ? meta.creditDivision : data.categories || [])
    .map((r) => ({ code: String(r.code || '').toUpperCase(), name: r.name || r.code, ugc: r.ugc ?? '-', credits: r.credits, order: r.order }));
  const base = supplied.length ? supplied : TEMPLATE_CATEGORIES.map((r) => ({ ...r }));
  const rows = base.map((row) => {
    let credits = row.credits;
    if (credits == null || credits === '') {
      if (row.code === 'MSC/UEC') credits = 32;
      else credits = totals[row.code] || 0;
    }
    const tpl = TEMPLATE_CATEGORIES.find((t) => t.code === row.code);
    return { ...row, name: row.name || tpl?.name || row.code, ugc: row.ugc ?? tpl?.ugc ?? '-', credits: num(credits), order: row.order ?? tpl?.order };
  }).sort(byOrderThen(['order'], (a, b) => a.code.localeCompare(b.code)));
  return { rows, totals };
};

// ─────────────────────────────────────────────────────────────────────────────
//  VALIDATION — "perfect PDF" gate report (never throws)
// ─────────────────────────────────────────────────────────────────────────────
export const validateCurriculumBookData = (data = {}) => {
  const errors = [];
  const warnings = [];
  const meta = mergeBookMeta(data);
  const courses = (data.courses || []).map(normalizeCourse);
  const programCourses = courses.filter((c) => !['UEC', 'MSC'].includes(c.category));
  const streamCourses = (data.minorStreams || []).flatMap((s) => (s.courses || []).map(normalizeCourse));
  const uecCourses = courses.filter((c) => c.category === 'UEC');

  if (!courses.length) errors.push('No courses found for this regulation/department; the book would be empty.');
  if (!data.department?.name && !data.department?.code) warnings.push('Department name/code missing; cover defaults will be used.');
  if (!data.regulation?.code && !data.regulation?.academicYear) warnings.push('Regulation code/year missing; cover/footer defaults (R24 / 2024) will be used.');

  const knownCategories = new Set([
    'MSC', 'UEC',
    ...TEMPLATE_CATEGORIES.map((c) => c.code),
    ...(data.categories || []).map((c) => String(c.code || '').toUpperCase()),
    ...meta.creditDivision.map((c) => String(c.code || '').toUpperCase()),
  ]);
  const seenCodes = new Set();
  for (const c of [...programCourses, ...uecCourses, ...streamCourses]) {
    const label = `${c.code} ${c.title}`.trim();
    if (!knownCategories.has(c.category)) {
      errors.push(`${label}: category "${c.category}" is not in the credit-division/category data.`);
    }
    if (seenCodes.has(c.code) && c.category !== 'UEC') warnings.push(`${label}: duplicate course code in the book.`);
    seenCodes.add(c.code);
    if (!c.outcomes.length) warnings.push(`${label}: missing Course Outcomes (COs).`);
    const hasUnits = c.units.some((u) => u.title || u.topics || u.description || u.html || u.practice.length);
    if (!hasUnits && !c.practice.length) warnings.push(`${label}: missing syllabus units/practice.`);
    if (!c.textbooks.length) warnings.push(`${label}: missing Text Books.`);
    if (!c.referenceMaterials.length) warnings.push(`${label}: missing Reference Books.`);
    if (!c.onlineResources.length) warnings.push(`${label}: missing Web Links.`);
    if (c.category === 'UEC' && !c.uecTheme) warnings.push(`${label}: UEC course has no theme; it will be grouped under "Others".`);
    if (c.category === 'UEC' && !c.offeredTo.length) warnings.push(`${label}: UEC course has no Offered-to programs.`);
  }

  const { rows } = categoryRowsOf(data, meta, programCourses);
  for (const row of rows) {
    if (['MSC/UEC', 'MC'].includes(row.code)) continue;
    if (!programCourses.some((c) => c.category === row.code)) {
      warnings.push(`Category ${row.code} (${String(row.name).replace(/\n/g, ' ')}) has no courses.`);
    }
  }
  const divisionTotal = rows.reduce((s, r) => s + num(r.credits), 0);
  const courseCreditTotal = programCourses.reduce((s, c) => s + c.credits.C, 0)
    + (rows.find((r) => r.code === 'MSC/UEC')?.credits || 0);
  if (divisionTotal !== meta.totalCredits) {
    warnings.push(`Credit-division total is ${divisionTotal}, program total is ${meta.totalCredits} (expected ${meta.totalCredits}).`);
  }
  if (courseCreditTotal !== meta.totalCredits) {
    warnings.push(`Course credits (+ MSC/UEC row) total ${courseCreditTotal}, program total is ${meta.totalCredits}; check semester/category course data.`);
  }
  for (let sem = 1; sem <= num(data.regulation?.semesterCount, 8); sem++) {
    if (programCourses.length && !programCourses.some((c) => c.semester === sem)) {
      warnings.push(`Semester ${ROMAN[sem - 1] || sem} has no courses.`);
    }
  }
  if (!meta.minorDegrees.length) warnings.push('No minor degrees listed for the department page.');
  if (!(data.minorStreams || []).length && !meta.minorStreamOfferings.length) {
    warnings.push('No minor streams listed; minor-stream tables will be omitted.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    summary: {
      programCourses: programCourses.length,
      uecCourses: uecCourses.length,
      minorStreams: (data.minorStreams || []).length,
      minorStreamCourses: streamCourses.length,
      creditDivisionTotal: divisionTotal,
      courseCreditTotal,
      programTotalCredits: meta.totalCredits,
    },
  };
};

// ─────────────────────────────────────────────────────────────────────────────
//  HTML SECTIONS
// ─────────────────────────────────────────────────────────────────────────────
const cell = (v) => (v === 0 || v === '' || v == null ? '' : escHtml(v));
const ltpcCells = (c) => `<td>${cell(c.credits.L)}</td><td>${cell(c.credits.T)}</td><td>${cell(c.credits.P)}</td><td>${cell(c.credits.C)}</td>`;

const courseTable = (title, rows, { offeredTo = false } = {}) => {
  if (!rows.length) return '';
  const sorted = [...rows].sort(byOrderThen(['categoryOrder', 'order', 'streamOrder'], bySemesterCode));
  const totals = sorted.reduce((a, c) => ({
    L: a.L + c.credits.L, T: a.T + c.credits.T, P: a.P + c.credits.P, C: a.C + c.credits.C,
  }), { L: 0, T: 0, P: 0, C: 0 });
  return `
  <div class="table-block">
    <h3 class="table-title">${escHtml(title)}</h3>
    <table class="struct-table">
      <thead><tr>
        <th>Course Code</th><th>Course Name</th><th>Level</th>
        <th>L</th><th>T</th><th>P</th><th>C</th>
        <th>CIE</th><th>SEE</th><th>Total</th>
        ${offeredTo ? '<th>Offered to Programs</th>' : ''}
        <th>Pre-requisite</th>
      </tr></thead>
      <tbody>
        ${sorted.map((c) => `<tr>
          <td>${escHtml(c.code)}</td><td class="ta-l">${escHtml(c.title)}</td><td>${escHtml(c.level)}</td>
          ${ltpcCells(c)}
          <td>${escHtml(c.cieSee.cie)}</td><td>${escHtml(c.cieSee.see)}</td><td>${escHtml(c.cieSee.total)}</td>
          ${offeredTo ? `<td>${escHtml(c.offeredTo.join(', ') || '-')}</td>` : ''}
          <td>${escHtml(c.prerequisite || '-')}</td>
        </tr>`).join('')}
        <tr class="total-row">
          <td colspan="3"><strong>Total</strong></td>
          <td><strong>${cell(totals.L)}</strong></td><td><strong>${cell(totals.T)}</strong></td>
          <td><strong>${cell(totals.P)}</strong></td><td><strong>${cell(totals.C)}</strong></td>
          <td colspan="${offeredTo ? 5 : 4}"></td>
        </tr>
      </tbody>
    </table>
  </div>`;
};

const formatBook = (item) => {
  if (!item) return '';
  if (typeof item === 'string') return item;
  const parts = [item.title, item.author, item.publisher, item.edition].filter(Boolean);
  if (item.isbn) parts.push(`ISBN: ${item.isbn}`);
  return parts.join(', ');
};
const formatLink = (item) => {
  if (!item) return '';
  if (typeof item === 'string') return item;
  return [item.url, item.description].filter(Boolean).join(' - ');
};
const numberedList = (items) => `
  <ol class="numbered">${items.map((i) => `<li>${escHtml(i)}</li>`).join('')}</ol>`;

const renderCoursePage = (c) => {
  const commonTo = c.commonTo.length
    ? `<div class="cp-common-to">(Common to ${escHtml(
        c.commonTo.length === 1 ? c.commonTo[0]
          : `${c.commonTo.slice(0, -1).join(', ')} & ${c.commonTo[c.commonTo.length - 1]}`)})</div>`
    : '';
  const matrix = (label, mappings, key, prefix, count) => {
    if (!c.outcomes.length) return '';
    const cols = Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
    return `
    <div class="cp-section">
      <p class="cp-label">${label}</p>
      <table class="cp-matrix">
        <thead><tr><th>CO/${prefix}</th>${cols.map((col) => `<th>${prefix === 'PO' ? `PO ${col.slice(2)}` : col}</th>`).join('')}</tr></thead>
        <tbody>${c.outcomes.map((co) => {
          const m = (mappings || []).find((x) => x.coCode === co.coCode)?.[key] || {};
          return `<tr><td><strong>${escHtml(co.coCode)}</strong></td>${cols.map((col) => `<td>${mappingValue(m, col)}</td>`).join('')}</tr>`;
        }).join('')}</tbody>
      </table>
    </div>`;
  };
  const unitsHtml = c.units.length
    ? c.units.map((u, i) => `
      <div class="cp-unit">
        <p class="cp-unit-head">UNIT – ${ROMAN[i] || u.unitNumber}</p>
        ${u.title ? `<p class="cp-unit-title">${escHtml(u.title)}${/[:.]$/.test(u.title.trim()) ? '' : ':'}</p>` : ''}
        ${u.html ? `<div class="cp-unit-body">${stripUnsafeHtml(u.html)}</div>` : ''}
        ${u.topics ? `<p class="cp-unit-body">${escHtml(u.topics)}</p>` : ''}
        ${u.description ? `<p class="cp-unit-body">${escHtml(u.description)}</p>` : ''}
        ${u.practice.length ? `<p class="cp-label">Practice:</p>${numberedList(u.practice)}` : ''}
      </div>`).join('')
    : (c.practice.length ? `<div class="cp-unit"><p class="cp-label">Practice:</p>${numberedList(c.practice)}</div>` : '');
  const refSection = (label, items) => (items.length
    ? `<div class="cp-unit"><p class="cp-label">${label}</p>${numberedList(items)}</div>` : '');

  return `
  <section class="course-page page-break">
    <div class="cp-title-block">
      <div class="cp-course-name">${escHtml(c.title)}</div>
      ${commonTo}
    </div>
    <div class="cp-meta-row">
      <div><strong>Course Code:</strong> ${escHtml(c.code)}</div>
      <table class="cp-ltpc">
        <thead><tr><th>L</th><th>T</th><th>P</th><th>C</th></tr></thead>
        <tbody><tr><td>${c.credits.L}</td><td>${c.credits.T}</td><td>${c.credits.P}</td><td>${c.credits.C}</td></tr></tbody>
      </table>
    </div>
    ${c.outcomes.length ? `
    <div class="cp-section">
      <p class="cp-label">Course Outcomes:</p>
      <p>At the end of the course, student will be able to:</p>
      <table class="cp-co-table"><tbody>
        ${c.outcomes.map((co) => `<tr><td class="cp-co-code">${escHtml(co.coCode)}:</td><td>${escHtml(co.description)}</td></tr>`).join('')}
      </tbody></table>
    </div>
    ${c.enableCOPO ? matrix('Mapping of Course Outcomes with Program Outcomes:', c.coPoMappings, 'po', 'PO', 11) : ''}
    ${c.enableCOPSO ? matrix('Mapping of Course Outcomes with Program Specific Outcomes:', c.coPsoMappings, 'pso', 'PSO', 2) : ''}
    ` : ''}
    ${unitsHtml}
    ${c.additionalPractice.length ? `<div class="cp-unit"><p class="cp-label">Additional Practice:</p>${numberedList(c.additionalPractice)}</div>` : ''}
    ${refSection('Text Books:', c.textbooks.map(formatBook).filter(Boolean))}
    ${refSection('Reference Books:', c.referenceMaterials.map(formatBook).filter(Boolean))}
    ${refSection('Web Links:', c.onlineResources.map(formatLink).filter(Boolean))}
  </section>`;
};

const CSS = `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  @page { size: A4 portrait; }
  body { font-family: "Times New Roman", Times, serif; color: #000; font-size: 11pt; line-height: 1.35; }
  .page-break { break-before: page; page-break-before: always; }
  .ta-l { text-align: left !important; }
  table { border-collapse: collapse; }
  /* Cover (template p.1: plain centered serif, no logo/border) */
  .cover { text-align: center; padding-top: 32mm; }
  .cover-title { font-size: 22pt; font-weight: 700; letter-spacing: .02em; margin-bottom: 22mm; }
  .cover-dept { font-size: 20pt; font-weight: 700; text-transform: uppercase; line-height: 1.3; margin-bottom: 16mm; }
  .cover-for { font-size: 12pt; margin-bottom: 8mm; }
  .cover-program { font-size: 15pt; font-weight: 700; text-transform: uppercase; margin-bottom: 4mm; }
  .cover-applicable { font-size: 11.5pt; margin-bottom: 34mm; }
  .cover-address { font-size: 11.5pt; }
  /* Department page (template p.2) */
  .dept-page h2 { font-size: 14pt; text-align: center; margin-bottom: 3mm; }
  .dept-page .dept-sub { text-align: center; font-weight: 700; font-size: 12pt; }
  .dept-page .dept-ay { text-align: center; margin-bottom: 10mm; }
  .dept-page h3 { font-size: 12pt; margin: 8mm 0 3mm; }
  .dept-page ul { list-style: none; margin-left: 8mm; }
  .dept-page li { margin-bottom: 2mm; }
  .dept-page .minor-degrees { margin-left: 18mm; }
  /* Credit division (template p.3) */
  .section-title { text-align: center; font-size: 13pt; font-weight: 700; margin-bottom: 8mm; }
  .credit-div-table { width: 100%; font-size: 11pt; }
  .credit-div-table th, .credit-div-table td { border: 1px solid #000; padding: 2.6mm 2.5mm; text-align: center; vertical-align: middle; }
  .level-legend { margin: 8mm 0 0 12mm; font-weight: 700; line-height: 1.9; }
  /* Structure tables */
  .table-block { margin-bottom: 9mm; }
  .table-title { text-align: center; font-size: 12pt; font-weight: 700; margin-bottom: 3mm; }
  .struct-table, .sem-table, .level-table { width: 100%; font-size: 9.5pt; line-height: 1.15; }
  .struct-table th, .struct-table td, .sem-table th, .sem-table td,
  .level-table th, .level-table td { border: 1px solid #000; padding: 1.4mm 1.6mm; text-align: center; vertical-align: middle; }
  .total-row td { font-weight: 700; }
  .sem-title { text-align: center; font-size: 12pt; font-weight: 700; margin-bottom: 3mm; }
  .abbrev-group { margin-bottom: 7mm; }
  .abbrev-group h3 { font-size: 12pt; margin-bottom: 2.5mm; }
  .abbrev-list { columns: 2; column-gap: 10mm; font-size: 10pt; line-height: 1.5; }
  /* Course pages */
  .course-page { font-size: 11pt; }
  .cp-title-block { text-align: center; margin-bottom: 7mm; }
  .cp-course-name { font-size: 13pt; font-weight: 700; }
  .cp-common-to { font-weight: 700; margin-top: 1.5mm; }
  .cp-meta-row { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6mm; }
  .cp-ltpc th, .cp-ltpc td { padding: 0.4mm 4mm; text-align: center; font-weight: 700; }
  .cp-section { margin-bottom: 5mm; }
  .cp-label { font-weight: 700; margin-bottom: 2mm; }
  .cp-co-table { width: 100%; }
  .cp-co-table td { padding: 0.6mm 0; vertical-align: top; }
  .cp-co-code { width: 14mm; font-weight: 700; white-space: nowrap; }
  .cp-matrix { margin: 2mm auto; font-size: 10pt; }
  .cp-matrix th, .cp-matrix td { border: 1px solid #000; padding: 1.2mm 2.4mm; text-align: center; min-width: 9mm; }
  .cp-unit { margin-top: 6mm; }
  .cp-unit-head { font-weight: 700; margin-bottom: 2.5mm; }
  .cp-unit-title { font-weight: 700; margin-bottom: 1.5mm; }
  .cp-unit-body { text-align: justify; margin-bottom: 2mm; }
  .numbered { margin-left: 10mm; }
  .numbered li { margin-bottom: 1.2mm; text-align: justify; }
`;

export const buildCurriculumBookHtml = (data = {}) => {
  const meta = mergeBookMeta(data);
  const deptName = data.department?.name || 'Computer Science and Engineering';
  const deptCode = data.department?.code || 'CSE';
  const degreeTitle = data.program?.degreeTitle || 'B. TECH. FOUR YEAR DEGREE PROGRAM';
  const degreeShort = data.program?.degreeShort || 'B.Tech';
  const applicableAY = applicableAYOf(data);
  const courses = (data.courses || []).map(normalizeCourse);
  const programCourses = courses.filter((c) => !['UEC', 'MSC'].includes(c.category));
  const uecCourses = courses.filter((c) => c.category === 'UEC');
  const minorStreams = [...(data.minorStreams || [])]
    .sort(byOrderThen(['order', 'displayOrder'], (a, b) => String(a.name).localeCompare(String(b.name))))
    .map((s) => ({ ...s, courses: (s.courses || []).map(normalizeCourse) }));
  const { rows: divisionRows } = categoryRowsOf(data, meta, programCourses);
  const divisionTotal = divisionRows.reduce((s, r) => s + num(r.credits), 0);

  // 1. Cover
  const cover = `
  <section class="cover">
    <div class="cover-title">PROGRAM CURRICULUM</div>
    <div class="cover-dept">${escHtml(deptName)}</div>
    <div class="cover-for">for</div>
    <div class="cover-program">${escHtml(degreeTitle)}</div>
    <div class="cover-applicable">(Applicable for the batches admitted from A.Y. ${escHtml(applicableAY)})</div>
    <div class="cover-address">${escHtml(meta.address)}</div>
  </section>`;

  // 2. Department page
  const minorDegreeNames = strList(meta.minorDegrees);
  const streamOfferings = minorStreams.length
    ? minorStreams.map((s) => ({ name: s.name, note: s.note || s.description || '' }))
    : meta.minorStreamOfferings.map((s) => (typeof s === 'string' ? { name: s, note: '' } : { name: s.name, note: s.note || '' }));
  const ugPrograms = meta.ugPrograms.length ? strList(meta.ugPrograms) : [`${degreeShort} in (${deptName})`];
  const departmentPage = `
  <section class="dept-page page-break">
    <h2>Department of ${escHtml(deptName)}</h2>
    <p class="dept-sub">${escHtml(degreeShort)} (${escHtml(deptCode)}) Program Curriculum-${escHtml(regulationYear(data))}</p>
    <p class="dept-ay">(Applicable for the batches admitted from the A.Y. ${escHtml(applicableAY)})</p>
    <h3>UG Programs Offered</h3>
    <ul>
      ${ugPrograms.map((p) => `<li>&#10148;&nbsp; ${escHtml(p)}</li>`).join('')}
      ${minorDegreeNames.length ? `<li>&#10148;&nbsp; ${escHtml(degreeShort)} in (${escHtml(deptName)}) with
        <ul class="minor-degrees">${minorDegreeNames.map((m) => `<li>&bull;&nbsp; Minor degree in ${escHtml(m.replace(/^minor degree in\s+/i, ''))}</li>`).join('')}</ul></li>` : ''}
    </ul>
    ${streamOfferings.length ? `
    <h3>Minor Streams offered in ${escHtml(degreeShort)} (${escHtml(deptName)})</h3>
    <ul>${streamOfferings.map((s) => `<li>&bull;&nbsp; Minor Stream in ${escHtml(String(s.name).replace(/^minor stream in\s+/i, ''))}${s.note ? ` ${escHtml(s.note)}` : ''}</li>`).join('')}</ul>` : ''}
  </section>`;

  // 3. Credit division + FC/IC/AC legend
  const creditDivision = `
  <section class="page-break">
    <h2 class="section-title">Credit Division Category-wise</h2>
    <table class="credit-div-table">
      <thead><tr><th>S.No</th><th>Broad Category of Course</th><th>UGC</th><th>Credits</th></tr></thead>
      <tbody>
        ${divisionRows.map((r, i) => `<tr>
          <td>${i + 1}</td>
          <td class="ta-l">${escHtml(r.name).replace(/\n/g, '<br>')}</td>
          <td>${escHtml(r.ugc)}</td><td>${escHtml(r.credits)}</td>
        </tr>`).join('')}
        <tr class="total-row">
          <td colspan="2">Total Credits to be earned for ${escHtml(degreeShort.replace('.', '. '))} Degree</td>
          <td>${meta.totalCredits}</td><td>${divisionTotal}</td>
        </tr>
      </tbody>
    </table>
    <div class="level-legend">
      <p>Foundation Courses – FC</p>
      <p>Intermediate-level Courses – IC</p>
      <p>Advanced Courses – AC</p>
    </div>
  </section>`;

  // 4. Category tables, minor-stream tables, UEC by theme
  const categoryName = (code) => {
    const fromData = (data.categories || []).find((c) => String(c.code).toUpperCase() === code);
    const fromDivision = divisionRows.find((r) => r.code === code);
    const tpl = TEMPLATE_CATEGORIES.find((t) => t.code === code);
    return fromData?.name || (fromDivision && !fromDivision.name.includes('\n') ? fromDivision.name : null) || tpl?.name || code;
  };
  const extraCategories = [...new Set(programCourses.map((c) => c.category))]
    .filter((code) => !TABLE_CATEGORY_ORDER.includes(code));
  const categoryTables = [...TABLE_CATEGORY_ORDER, ...extraCategories]
    .map((code) => courseTable(categoryName(code), programCourses.filter((c) => c.category === code)))
    .filter(Boolean).join('');
  const minorStreamTables = minorStreams
    .map((s) => courseTable(`Minor Stream: ${s.name}`, s.courses))
    .filter(Boolean).join('');
  const uecThemes = [...new Set(uecCourses.map((c) => c.uecTheme || 'Others'))];
  const uecTables = uecCourses.length ? `
    <h2 class="section-title">UNIVERSITY OPEN ELECTIVE COURSES</h2>
    ${uecThemes.map((theme) => courseTable(theme, uecCourses.filter((c) => (c.uecTheme || 'Others') === theme), { offeredTo: true })).join('')}` : '';
  const structureSection = (categoryTables || minorStreamTables || uecTables)
    ? `<section class="page-break">${categoryTables}${minorStreamTables}${uecTables}</section>` : '';

  // 5. FC / IC / AC lists
  const levelNames = { FC: 'Foundation Courses (FC)', IC: 'Intermediate-Level Courses (IC)', AC: 'Advanced Courses (AC)' };
  const hasElectives = minorStreams.length > 0 || uecCourses.length > 0;
  const levelLists = ['FC', 'IC', 'AC'].map((level) => {
    const rows = programCourses.filter((c) => c.level === level)
      .sort(byOrderThen(['categoryOrder', 'order'], bySemesterCode));
    if (!rows.length) return '';
    return `
    <div class="table-block">
      <h3 class="table-title">${levelNames[level]}</h3>
      <table class="level-table">
        <thead><tr><th>Course Name</th><th>Category</th><th>L</th><th>T</th><th>P</th><th>C</th></tr></thead>
        <tbody>
          ${rows.map((c) => `<tr><td class="ta-l">${escHtml(c.title)}</td><td>${escHtml(c.category)}</td>${ltpcCells(c)}</tr>`).join('')}
          ${hasElectives ? `<tr><td class="ta-l">Courses from Minor Stream(s) or University Open Elective(s)</td><td>MSC/UEC</td><td></td><td></td><td></td><td></td></tr>` : ''}
        </tbody>
      </table>
    </div>`;
  }).filter(Boolean).join('');

  // 6. Abbreviation legend (supplied, else derived from course abbreviations)
  let abbreviations = meta.abbreviations.map((a) => (typeof a === 'string'
    ? { code: a.split(/\s*[-–:]\s*/)[0], title: a.split(/\s*[-–:]\s*/).slice(1).join(' - '), group: '' }
    : { code: a.code || a.abbreviation, title: a.title || a.name, group: a.group || a.level || '', order: a.order }));
  if (!abbreviations.length) {
    const seen = new Set();
    abbreviations = [...programCourses, ...uecCourses, ...minorStreams.flatMap((s) => s.courses)]
      .filter((c) => c.abbreviation && !seen.has(c.abbreviation) && seen.add(c.abbreviation))
      .map((c) => ({ code: c.abbreviation, title: c.title, group: c.level }));
  }
  const abbrevGroups = [...new Set(abbreviations.map((a) => a.group || ''))];
  const groupTitle = (g) => ({ FC: 'Foundation Level Courses:', IC: 'Intermediate Level Courses:', AC: 'Advanced Level Courses:' }[g] || (g ? `${g}:` : 'Course Abbreviations:'));
  const abbreviationSection = abbreviations.length ? `
    ${abbrevGroups.map((g) => `
    <div class="abbrev-group">
      <h3>${escHtml(groupTitle(g))}</h3>
      <div class="abbrev-list">
        ${abbreviations.filter((a) => (a.group || '') === g)
          .sort(byOrderThen(['order'], (a, b) => String(a.code).localeCompare(String(b.code))))
          .map((a) => `<div>${escHtml(a.code)} - ${escHtml(a.title)}</div>`).join('')}
      </div>
    </div>`).join('')}` : '';
  const levelSection = (levelLists || abbreviationSection)
    ? `<section class="page-break">${levelLists}${abbreviationSection}</section>` : '';

  // 7. Semester-wise I-VIII
  const semesterCount = num(data.regulation?.semesterCount, 8) || 8;
  const semesterBlocks = Array.from({ length: semesterCount }, (_, i) => {
    const sem = i + 1;
    const rows = programCourses.filter((c) => c.semester === sem)
      .sort(byOrderThen(['semesterOrder', 'order'], (a, b) => String(a.code).localeCompare(String(b.code))));
    if (!rows.length) return '';
    const totals = rows.reduce((a, c) => ({
      L: a.L + c.credits.L, T: a.T + c.credits.T, P: a.P + c.credits.P,
      C: a.C + c.credits.C, H: a.H + c.totalHours,
    }), { L: 0, T: 0, P: 0, C: 0, H: 0 });
    return `
    <div class="table-block">
      <h3 class="sem-title">${ROMAN[i] || sem} SEMESTER</h3>
      <table class="sem-table">
        <thead>
          <tr><th rowspan="2">Course code</th><th rowspan="2">Course Title</th>
              <th colspan="2">Course</th><th colspan="4">Credits</th><th rowspan="2">Total Hours</th></tr>
          <tr><th>Category</th><th>Level</th><th>L</th><th>T</th><th>P</th><th>Total</th></tr>
        </thead>
        <tbody>
          ${rows.map((c) => `<tr>
            <td>${escHtml(c.code)}</td><td class="ta-l">${escHtml(c.title)}</td>
            <td>${escHtml(c.category)}</td><td>${escHtml(c.level)}</td>
            <td>${cell(c.credits.L)}</td><td>${cell(c.credits.T)}</td><td>${cell(c.credits.P)}</td>
            <td>${cell(c.credits.C)}</td><td>${cell(c.totalHours)}</td>
          </tr>`).join('')}
          <tr class="total-row"><td colspan="4">Total</td>
            <td>${cell(totals.L)}</td><td>${cell(totals.T)}</td><td>${cell(totals.P)}</td>
            <td>${totals.C}</td><td>${totals.H}</td></tr>
        </tbody>
      </table>
    </div>`;
  }).filter(Boolean).join('');
  const semesterSection = semesterBlocks
    ? `<section class="page-break"><h2 class="section-title">Suggestive Semester-wise Curriculum</h2>${semesterBlocks}</section>` : '';

  // 8. Course pages (deduped by code: e.g. AI is both MCC and UEC)
  const seen = new Set();
  const syllabusCourses = [...programCourses, ...minorStreams.flatMap((s) => s.courses), ...uecCourses]
    .filter((c) => !seen.has(c.code) && seen.add(c.code))
    .sort(byOrderThen(['syllabusOrder', 'order'], bySemesterCode));
  const coursePages = syllabusCourses.map(renderCoursePage).join('');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<title>${escHtml(footerLabelOf(data))}</title><style>${CSS}</style></head>
<body>
${cover}
${departmentPage}
${creditDivision}
${structureSection}
${levelSection}
${semesterSection}
${coursePages}
</body></html>`;
};

// ─────────────────────────────────────────────────────────────────────────────
//  SAMPLE DATA (template-verified rows) — lets the coordinator render a
//  sample PDF without a DB. Values copied from the R24 template text.
// ─────────────────────────────────────────────────────────────────────────────
export const buildSampleCurriculumBookData = () => ({
  program: {
    name: 'B.Tech', code: 'BTECH', degreeShort: 'B.Tech',
    degreeTitle: 'B. TECH. FOUR YEAR DEGREE PROGRAM', totalCredits: 160,
    address: DEFAULT_ADDRESS, applicableAY: '2024-25',
    ugPrograms: ['B. Tech in (Computer Science and Engineering)'],
    minorDegrees: [
      'Civil Engineering', 'Electrical and Electronics Engineering', 'Mechanical Engineering',
      'Electronics and Communication Engineering', 'Petroleum Technology', 'Mining Engineering',
      'Agricultural Engineering', 'Entrepreneurship Development and Incubation',
    ],
  },
  department: { name: 'Computer Science and Engineering', code: 'CSE' },
  regulation: { code: 'R24', academicYear: 2024, applicableAY: '2024-25', semesterCount: 8 },
  categories: TEMPLATE_CATEGORIES.filter((c) => c.code !== 'MSC/UEC'),
  creditDivision: TEMPLATE_CATEGORIES.map((c) => ({
    ...c, credits: { MCC: 81, 'MSC/UEC': 32, MDC: 9, AEC: 7, SEC: 9, VAC: 6, SI: 4, PROJ: 12, MC: 0 }[c.code],
  })),
  courses: [
    {
      code: '241MA001', title: 'Linear algebra & Calculus', category: 'MCC', level: 'FC', semester: 1, order: 1,
      credits: { L: 2, T: 1, P: 0, C: 3 }, prerequisiteShortCode: '-', abbreviation: 'LAC',
      commonTo: ['CSE', 'IT', 'AIML', 'CSE (DS)'],
      courseOutcomes: [{ coCode: 'CO1', description: 'Solve systems of linear equations using matrix methods.' }],
      coPoMappings: [{ coCode: 'CO1', po: { PO1: 3, PO2: 2 } }],
      coPsoMappings: [{ coCode: 'CO1', pso: { PSO1: 1 } }],
      units: [{ unitNumber: 1, title: 'Matrices', topics: 'Rank of a matrix, system of linear equations.', practice: ['Solve linear systems using Gauss elimination.'] }],
      textbooks: [{ title: 'Higher Engineering Mathematics', author: 'B. S. Grewal', publisher: 'Khanna Publishers', edition: '44th Edition', isbn: '978-9383284239' }],
      referenceMaterials: [{ title: 'Advanced Engineering Mathematics', author: 'Erwin Kreyszig', publisher: 'Wiley', isbn: '978-8126554232' }],
      onlineResources: [{ url: 'https://nptel.ac.in/courses/111105112' }],
    },
    {
      code: '241CH002', title: 'Applied Chemistry', category: 'MCC', level: 'FC', semester: 1, order: 2,
      credits: { L: 2, T: 0, P: 1, C: 3 }, prerequisiteShortCode: '-', abbreviation: 'AChe',
      courseOutcomes: [{ coCode: 'CO1', description: 'Explain water treatment methods.' }],
      units: [{ unitNumber: 1, title: 'Water Technology', topics: 'Hardness of water, EDTA method.', practice: ['Determination of hardness of a ground water sample'] }],
      textbooks: [{ title: 'Engineering Chemistry', author: 'Prasanta Rath, S. Aruna Kumari', publisher: 'CENGAGE Learning', isbn: '978-93-5350-651-3' }],
      referenceMaterials: [], onlineResources: [{ url: 'https://archive.nptel.ac.in/courses/104/106/104106096/' }],
    },
    {
      code: '241AI002', title: 'Artificial Intelligence', category: 'MCC', level: 'IC', semester: 4, order: 3,
      credits: { L: 2, T: 0, P: 1, C: 3 }, prerequisiteShortCode: 'DAP', abbreviation: 'AI',
      commonTo: ['CSE', 'IT', 'AIML', 'CSE (DS)'],
      courseOutcomes: [
        { coCode: 'CO1', description: 'Illustrate the historical development of AI, key milestones and contributors.' },
        { coCode: 'CO2', description: 'Apply the basic principles of AI in problem solving' },
      ],
      coPoMappings: [{ coCode: 'CO1', po: { PO1: 3, PO4: 1, PO8: 1, PO9: 1, PO11: 1 } }, { coCode: 'CO2', po: { PO1: 3, PO2: 2, PO4: 2 } }],
      coPsoMappings: [{ coCode: 'CO1', pso: { PSO1: 1 } }, { coCode: 'CO2', pso: { PSO1: 2, PSO2: 1 } }],
      units: [
        { unitNumber: 1, title: 'Introduction', topics: 'What Is AI? The Foundations of Artificial Intelligence, Agents and Environments.', practice: ['Introduction to LISP: simple recursive functions and list manipulation', 'Introduction to Prolog: facts, rules, and queries.'] },
        { unitNumber: 2, title: 'Problem formulation', topics: 'Search strategies, Uninformed and Informed Search.', practice: ['Implementation of DFS for water jug problem using LISP/PROLOG'] },
      ],
      additionalPractice: ['Implement A* search for the 8-puzzle problem.'],
      textbooks: [{ title: 'Artificial Intelligence: A Modern Approach', author: 'Stuart Russell and Peter Norvig', publisher: 'Pearson', edition: '3rd Edition', isbn: '978-9332543515' }],
      referenceMaterials: [{ title: 'Artificial Intelligence', author: 'Saroj Kaushik', publisher: 'Cengage Learning India', isbn: '978-8131510995' }],
      onlineResources: [{ url: 'https://nptel.ac.in/courses/106105077' }, { url: 'https://aima.cs.berkeley.edu' }],
    },
    {
      code: '241EN001', title: 'Essential Cognitive Skills for Engineers', category: 'AEC', level: 'FC', semester: 1, order: 4,
      credits: { L: 0, T: 0, P: 1, C: 1 }, cieSee: { cieMaxMarks: 100, seeMaxMarks: 0 },
      prerequisiteShortCode: '-', abbreviation: 'ECSE',
      courseOutcomes: [{ coCode: 'CO1', description: 'Apply cognitive skills for engineering problem solving.' }],
      practice: ['Aptitude and reasoning practice sessions.'],
      textbooks: [], referenceMaterials: [], onlineResources: [],
    },
    {
      code: '241AI027', title: 'AI & Data Science', category: 'UEC', level: 'IC', semester: 5, order: 5,
      credits: { L: 2, T: 0, P: 1, C: 3 }, prerequisiteShortCode: 'DAP', uecTheme: 'AI & ML',
      offeredTo: ['CE', 'EEE', 'ME', 'ECE', 'PT', 'Min.E'],
      courseOutcomes: [{ coCode: 'CO1', description: 'Apply AI techniques to data science problems.' }],
      units: [{ unitNumber: 1, title: 'Introduction', topics: 'AI and data science foundations.', practice: [] }],
      textbooks: [], referenceMaterials: [], onlineResources: [],
    },
  ],
  minorStreams: [
    {
      name: 'Network Security', order: 1,
      courses: [{
        code: '241CS032', title: 'Cyber Security Essentials', category: 'MSC', level: 'FC', semester: 3, streamOrder: 1,
        credits: { L: 2, T: 0, P: 1, C: 3 }, prerequisiteShortCode: '-',
        courseOutcomes: [{ coCode: 'CO1', description: 'Explain cyber security essentials.' }],
        units: [{ unitNumber: 1, title: 'Introduction', topics: 'Cyber security fundamentals.', practice: [] }],
        textbooks: [], referenceMaterials: [], onlineResources: [],
      }],
    },
    { name: 'Machine Intelligence', order: 2, courses: [] },
    { name: 'Cyber Security industry integrated Program', note: '- L&T', order: 3, courses: [] },
    { name: 'Cloud Infrastructure', note: '(Certification Programs - CISCO, Red hat, Oracle, AWS, Google & Microsoft)', order: 4, courses: [] },
  ],
});

export default buildCurriculumBookHtml;
