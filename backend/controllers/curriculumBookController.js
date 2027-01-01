import mongoose from 'mongoose';
import puppeteer from 'puppeteer';
import CourseVersion from '../models/CourseVersion.js';
import Regulation from '../models/Regulation.js';
import MinorStream from '../models/MinorStream.js';
import MinorDegree from '../models/MinorDegree.js';
import CourseCategory from '../models/CourseCategory.js';
import Department from '../models/Department.js';
import Program from '../models/Program.js';
import PrerequisiteLink from '../models/PrerequisiteLink.js';
import AuditLog from '../models/AuditLog.js';
import { generateCurriculumDocx } from '../services/curriculumDocxService.js';
import { getCourseLevelCode } from '../services/curriculumDataService.js';
import {
  buildCurriculumBookHtml,
  buildSampleCurriculumBookData,
  validateCurriculumBookData,
  curriculumBookFooterTemplate,
  footerLabelOf,
  stripUnsafeHtml,
  escHtml,
} from '../utils/curriculumBookHtml.js';

// Pure ditto-template builder, re-exported so a sample book can be rendered
// without a DB: buildCurriculumBookHtml(buildSampleCurriculumBookData()).
export {
  buildCurriculumBookHtml,
  buildSampleCurriculumBookData,
  validateCurriculumBookData,
  curriculumBookFooterTemplate,
};

const CURRICULUM_REVIEW_STATUSES = ['Draft', 'Submitted', 'Published', 'Archived', 'Unlocked'];

const idsEqual = (left, right) => String(left || '') === String(right || '');

const normalizeReviewEntry = (entry, regulationId) => ({
  regulationId: String(regulationId || ''),
  departmentId: String(entry?.departmentId?._id || entry?.departmentId || ''),
  status: entry?.status || 'Draft',
  remarks: entry?.remarks || '',
  submittedBy: entry?.submittedBy || null,
  submittedAt: entry?.submittedAt || null,
  reviewedBy: entry?.reviewedBy || null,
  publishedBy: entry?.publishedBy || null,
  publishedAt: entry?.publishedAt || null,
  returnedBy: entry?.returnedBy || null,
  returnedAt: entry?.returnedAt || null,
  updatedBy: entry?.updatedBy || null,
  updatedAt: entry?.updatedAt || null,
});

const getReviewForDepartment = (regulation, departmentId) => {
  const review = (regulation?.curriculumBookReviews || []).find(item =>
    idsEqual(item.departmentId?._id || item.departmentId, departmentId)
  );
  return review
    ? normalizeReviewEntry(review, regulation._id)
    : normalizeReviewEntry({ departmentId, status: 'Draft' }, regulation?._id);
};

const isCurriculumBookPublished = async (regulationId, departmentId) => {
  if (!mongoose.Types.ObjectId.isValid(regulationId) || !mongoose.Types.ObjectId.isValid(departmentId)) {
    return false;
  }
  const regulation = await Regulation.findOne({ _id: regulationId, isDeleted: { $ne: true } }).lean();
  if (!regulation) return false;
  return getReviewForDepartment(regulation, departmentId).status === 'Published';
};

const ensureFacultyPublishedAccess = async (req, regulationId, departmentId) => {
  if (req.user.role !== 'Faculty') return null;
  if (!regulationId || !departmentId) {
    return 'Faculty can export only a published curriculum book with regulation and department context.';
  }
  if (req.user.departmentId && !idsEqual(req.user.departmentId, departmentId)) {
    return 'Faculty can access curriculum books only for their assigned department.';
  }
  const published = await isCurriculumBookPublished(regulationId, departmentId);
  return published ? null : 'This curriculum book is not published by Admin yet.';
};

// ─────────────────────────────────────────────────────────────────────────────
//  LOAD STRUCTURED BOOK DATA (regulation + department -> ditto template data)
// ─────────────────────────────────────────────────────────────────────────────
export const loadCurriculumBookData = async (regulationId, departmentId) => {
  const regulation = await Regulation.findOne({ _id: regulationId, isDeleted: { $ne: true } })
    .populate('programId').lean();
  if (!regulation) return null;
  const program = regulation.programId && typeof regulation.programId === 'object'
    ? regulation.programId : null;
  const department = departmentId && mongoose.Types.ObjectId.isValid(departmentId)
    ? await Department.findById(departmentId).lean() : null;

  const versions = await CourseVersion.find({ regulationId: regulation._id, isDeleted: { $ne: true } })
    .populate({ path: 'courseId', populate: { path: 'departmentId' } })
    .lean();

  // Prerequisite short codes from PrerequisiteLink (e.g. PPSC / DAP).
  const prereqLinks = await PrerequisiteLink.find({ regulationId: regulation._id, isDeleted: { $ne: true } })
    .populate('sourceCourseId').lean();
  const prereqByTarget = {};
  for (const link of prereqLinks) {
    const target = String(link.targetCourseId?._id || link.targetCourseId || '');
    const short = link.sourceCourseId?.abbreviation || link.sourceCourseId?.keyword || link.sourceCourseId?.code;
    if (target && short) (prereqByTarget[target] ||= []).push(short);
  }
  const enrich = (version) => {
    if (!version) return version;
    const courseId = String(version.courseId?._id || version.courseId || '');
    return {
      ...version,
      prerequisiteShortCode: version.prerequisiteShortCode
        || (prereqByTarget[courseId] ? prereqByTarget[courseId].join(', ') : ''),
    };
  };

  const deptId = department ? String(department._id) : '';
  const courses = versions
    .filter(v => !deptId
      || String(v.courseId?.departmentId?._id || v.courseId?.departmentId || '') === deptId
      || v.category === 'UEC')
    .map(enrich);

  // Categories: regulation-specific rows win over global (regulationId null).
  const categoryDocs = await CourseCategory.find({
    $or: [{ regulationId: regulation._id }, { regulationId: null }],
  }).sort({ order: 1, code: 1 }).lean();
  const categoriesByCode = {};
  for (const cat of categoryDocs) {
    const code = String(cat.code || '').toUpperCase();
    if (!categoriesByCode[code] || cat.regulationId) categoriesByCode[code] = cat;
  }
  const categories = Object.values(categoriesByCode);

  // Minor streams with their courses resolved to CourseVersions (credits,
  // level, CIE/SEE, syllabus) instead of bare Course stubs.
  const versionByCourseId = {};
  for (const v of versions) versionByCourseId[String(v.courseId?._id || v.courseId || '')] = v;
  const streamDocs = deptId
    ? await MinorStream.find({ regulationId: regulation._id, departmentId: deptId, isDeleted: { $ne: true } })
        .populate('courses').sort({ displayOrder: 1, name: 1 }).lean()
    : [];
  const minorStreams = streamDocs.map(stream => ({
    name: stream.name,
    note: stream.note || '',
    order: stream.displayOrder || 0,
    courses: (stream.courses || []).map(courseDoc => {
      const version = versionByCourseId[String(courseDoc._id)];
      if (version) {
        const membership = (version.minorStreamMembership || [])
          .find(m => m.streamCode === stream.streamCode || m.streamName === stream.name);
        return { ...enrich(version), category: version.category || 'MSC', streamOrder: version.streamOrder || membership?.order || 0 };
      }
      return { code: courseDoc.code, title: courseDoc.title, category: 'MSC', abbreviation: courseDoc.abbreviation || courseDoc.keyword || '' };
    }),
  }));

  // Minor degrees for the department page: stored metadata first, else
  // published MinorDegree records for this regulation.
  let minorDegrees = (regulation.minorDegrees?.length ? regulation.minorDegrees : program?.minorDegrees) || [];
  if (!minorDegrees.length) {
    const published = await MinorDegree.find({
      regulationId: regulation._id, status: 'Published', isDeleted: { $ne: true },
    }).sort({ displayOrder: 1, minorName: 1 }).lean();
    minorDegrees = [...new Set(published.map(m => m.minorName).filter(Boolean))];
  }

  const degreeShort = program?.degreeShort
    || (/b\.?\s?tech/i.test(`${program?.code || ''} ${program?.name || ''}`) ? 'B.Tech' : program?.name || 'B.Tech');

  return {
    program: {
      ...(program || {}),
      degreeShort,
      degreeTitle: program?.degreeTitle || 'B. TECH. FOUR YEAR DEGREE PROGRAM',
      totalCredits: program?.totalCredits || 160,
      minorDegrees,
    },
    department: department
      ? { name: department.name, code: department.code }
      : { name: 'Computer Science and Engineering', code: 'CSE' },
    regulation: {
      code: regulation.code,
      academicYear: regulation.academicYear,
      applicableAY: regulation.applicableAY || program?.applicableAY || '',
      semesterCount: regulation.semesterCount || program?.numberOfSemesters || 8,
      address: regulation.address || program?.address || '',
      minorDegrees,
      minorStreams: regulation.minorStreams?.length ? regulation.minorStreams : program?.minorStreams,
      creditDivision: regulation.creditDivision?.length ? regulation.creditDivision : program?.creditDivision,
      abbreviations: regulation.abbreviations?.length ? regulation.abbreviations : program?.abbreviations,
    },
    categories,
    courses,
    minorStreams,
    _regulation: regulation,
    _department: department,
  };
};

const renderPdfBuffer = async (html, footerData) => {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      // No portal header/logo: empty header, template footer only.
      headerTemplate: '<span></span>',
      footerTemplate: curriculumBookFooterTemplate(footerData),
      margin: { top: '18mm', right: '18mm', bottom: '18mm', left: '18mm' },
    });
  } finally {
    await browser.close().catch(() => {});
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  REVIEW WORKFLOW (unchanged)
// ─────────────────────────────────────────────────────────────────────────────
export const listReviewStatuses = async (req, res, next) => {
  try {
    const { regulationId, departmentId, status } = req.query;
    const filter = { isDeleted: { $ne: true } };
    if (regulationId) {
      if (!mongoose.Types.ObjectId.isValid(regulationId)) {
        return res.status(400).json({ message: 'Invalid regulation ID' });
      }
      filter._id = regulationId;
    }

    const regulations = await Regulation.find(filter).select('code academicYear programId curriculumBookReviews').lean();
    const reviews = [];

    for (const regulation of regulations) {
      const entries = Array.isArray(regulation.curriculumBookReviews) ? regulation.curriculumBookReviews : [];
      for (const entry of entries) {
        if (departmentId && !idsEqual(entry.departmentId, departmentId)) continue;
        if (status && entry.status !== status) continue;
        reviews.push({
          ...normalizeReviewEntry(entry, regulation._id),
          regulationCode: regulation.code,
          academicYear: regulation.academicYear,
          programId: regulation.programId,
        });
      }

      if (departmentId && !entries.some(entry => idsEqual(entry.departmentId, departmentId)) && (!status || status === 'Draft')) {
        reviews.push({
          ...normalizeReviewEntry({ departmentId, status: 'Draft' }, regulation._id),
          regulationCode: regulation.code,
          academicYear: regulation.academicYear,
          programId: regulation.programId,
        });
      }
    }

    return res.status(200).json({ reviews });
  } catch (error) {
    return next(error);
  }
};

export const updateReviewStatus = async (req, res, next) => {
  try {
    const { regulationId, departmentId, status, remarks = '' } = req.body;

    if (!mongoose.Types.ObjectId.isValid(regulationId) || !mongoose.Types.ObjectId.isValid(departmentId)) {
      return res.status(400).json({ message: 'Valid regulationId and departmentId are required.' });
    }
    if (!CURRICULUM_REVIEW_STATUSES.includes(status)) {
      return res.status(400).json({ message: `Invalid status. Use one of: ${CURRICULUM_REVIEW_STATUSES.join(', ')}` });
    }
    if (req.user.role === 'HOD') {
      if (status !== 'Submitted') {
        return res.status(403).json({ message: 'HOD can only submit curriculum books for Admin review.' });
      }
      if (req.user.departmentId && !idsEqual(req.user.departmentId, departmentId)) {
        return res.status(403).json({ message: 'HOD can submit only their assigned department curriculum book.' });
      }
    }

    const regulation = await Regulation.findOne({ _id: regulationId, isDeleted: { $ne: true } });
    if (!regulation) return res.status(404).json({ message: 'Regulation not found.' });

    const department = await Department.findById(departmentId).lean();
    if (!department) return res.status(404).json({ message: 'Department not found.' });

    const now = new Date();
    const existingReviews = Array.isArray(regulation.curriculumBookReviews)
      ? regulation.curriculumBookReviews.map(entry => entry.toObject ? entry.toObject() : entry)
      : [];
    const existingIndex = existingReviews.findIndex(entry => idsEqual(entry.departmentId, departmentId));
    const previous = existingIndex >= 0 ? existingReviews[existingIndex] : { departmentId, status: 'Draft' };

    const nextEntry = {
      ...previous,
      departmentId,
      status,
      remarks,
      reviewedBy: req.user.id,
      updatedBy: req.user.id,
      updatedAt: now,
    };

    if (status === 'Submitted') {
      nextEntry.submittedBy = req.user.id;
      nextEntry.submittedAt = now;
    }
    if (status === 'Published') {
      nextEntry.publishedBy = req.user.id;
      nextEntry.publishedAt = now;
    }
    if (status === 'Archived') {
      nextEntry.archivedBy = req.user.id;
      nextEntry.archivedAt = now;
    }
    if (status === 'Unlocked') {
      nextEntry.unlockedBy = req.user.id;
      nextEntry.unlockedAt = now;
    }

    if (existingIndex >= 0) {
      existingReviews[existingIndex] = nextEntry;
    } else {
      existingReviews.push(nextEntry);
    }

    await Regulation.updateOne(
      { _id: regulation._id },
      { $set: { curriculumBookReviews: existingReviews } },
      { runValidators: false }
    );

    await AuditLog.create({
      userId: req.user.id,
      userName: req.user.name,
      userEmail: req.user.email,
      action: `CURRICULUM_BOOK_${status.toUpperCase().replace(/\s+/g, '_')}`,
      details: `Curriculum book for ${department.code} / ${regulation.code} marked as ${status}.${remarks ? ` Remarks: ${remarks}` : ''}`,
      category: 'Academic'
    });

    return res.status(200).json({
      message: `Curriculum book marked as ${status}.`,
      review: {
        ...normalizeReviewEntry(nextEntry, regulation._id),
        regulationCode: regulation.code,
        departmentName: department.name,
        departmentCode: department.code,
      }
    });
  } catch (error) {
    return next(error);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  UPLOADED-BOOK HANDLERS (legacy, kept for structure compatibility)
//  The CurriculumBook/CurriculumSection/CurriculumVersion models do not exist
//  in this codebase, so these handlers previously crashed with a
//  ReferenceError if ever called (they are not routed). They now fail cleanly
//  and point at the structured generation path instead of embedding an old
//  uploaded book into a new one (which duplicated its content + footers).
// ─────────────────────────────────────────────────────────────────────────────
const uploadedBookUnavailable = (req, res) => res.status(400).json({
  message: 'Uploaded curriculum-book storage is not available in this deployment. '
    + 'Generate the book from structured data with regulationId + departmentId instead.',
});
export const uploadCurriculum = uploadedBookUnavailable;
export const listCurriculums = uploadedBookUnavailable;
export const getCurriculum = uploadedBookUnavailable;
export const updateCurriculum = uploadedBookUnavailable;
export const deleteCurriculum = uploadedBookUnavailable;
export const createVersion = uploadedBookUnavailable;
export const getVersionHistory = uploadedBookUnavailable;
export const restoreVersion = uploadedBookUnavailable;
export const updateStatus = uploadedBookUnavailable;

// ─────────────────────────────────────────────────────────────────────────────
//  VALIDATION REPORT — POST /api/curriculum-books/export/validate
//  Body: { regulationId, departmentId } -> { validation: {valid, errors,
//  warnings, summary} } (missing COs/units/books, credit total vs program
//  total, missing category/semester data). Also available on export/pdf via
//  { validateOnly: true }; normal PDF export carries the counts in
//  X-Curriculum-Validation-Errors / -Warnings headers, and
//  { strictValidation: true } blocks generation (422) when errors exist.
// ─────────────────────────────────────────────────────────────────────────────
export const validateBook = async (req, res, next) => {
  try {
    const { regulationId, departmentId } = { ...req.query, ...req.body };
    if (!regulationId || !mongoose.Types.ObjectId.isValid(regulationId)) {
      return res.status(400).json({ message: 'Valid regulationId is required.' });
    }
    const facultyAccessError = await ensureFacultyPublishedAccess(req, regulationId, departmentId);
    if (facultyAccessError) return res.status(403).json({ message: facultyAccessError });
    const data = await loadCurriculumBookData(regulationId, departmentId);
    if (!data) return res.status(404).json({ message: 'Regulation not found' });
    return res.status(200).json({ validation: validateCurriculumBookData(data) });
  } catch (error) {
    return next(error);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  EXPORT PDF — Puppeteer, ditto template for the regulation path.
//  Modes (existing API kept):
//   A. regulationId + departmentId -> handbook generated from structured data
//      (cover/department/credit-division/category+minor+UEC tables/FC-IC-AC/
//      abbreviations/semester-wise/course pages; template footer only).
//   B. htmlContent (+styles) -> legacy client-rendered export, kept for admin
//      workflows but sanitized (scripts/handlers/javascript: URLs stripped;
//      external <base> ignored) and given the same template footer.
//   C. curriculumBookId alone -> 400 (uploaded-book embedding removed: it
//      duplicated the old book inside the new one; see note above). If
//      regulationId is also supplied, mode A is used.
// ─────────────────────────────────────────────────────────────────────────────
export const exportPdf = async (req, res, next) => {
  try {
    const {
      curriculumBookId, regulationId, departmentId, htmlContent, styles, baseUrl,
      validateOnly, strictValidation,
    } = req.body || {};

    const facultyAccessError = await ensureFacultyPublishedAccess(req, regulationId, departmentId);
    if (facultyAccessError) {
      return res.status(403).json({ message: facultyAccessError });
    }

    let html = '';
    let pdfFilename = 'curriculum_book.pdf';
    let footerData = {};
    let validation = null;

    if (regulationId) {
      // Mode A: ditto handbook from structured data.
      if (!mongoose.Types.ObjectId.isValid(regulationId)) {
        return res.status(400).json({ message: 'Invalid regulation ID' });
      }
      const data = await loadCurriculumBookData(regulationId, departmentId);
      if (!data) return res.status(404).json({ message: 'Regulation not found' });
      validation = validateCurriculumBookData(data);
      if (validateOnly) return res.status(200).json({ validation });
      if (strictValidation && !validation.valid) {
        return res.status(422).json({
          message: 'Curriculum book validation failed; fix the errors or export without strictValidation.',
          validation,
        });
      }
      html = buildCurriculumBookHtml(data);
      footerData = data;
      pdfFilename = `${data.regulation.code || 'R24'}_${data.department.code || 'CSE'}_CurriculumBook.pdf`;
    } else if (htmlContent) {
      // Mode B: legacy client HTML, sanitized, template footer only.
      const safeStyles = String(styles || '')
        .replace(/<\/?style[^>]*>/gi, '')
        .replace(/@import[^;]+;/gi, '')
        .replace(/url\(\s*['"]?(?:javascript|data:text\/html):[^)]*\)/gi, 'none');
      // Only a relative base is honoured; an absolute external base would let
      // Puppeteer fetch arbitrary origins (SSRF) from client-supplied HTML.
      const safeBase = typeof baseUrl === 'string' && baseUrl.startsWith('/') && !baseUrl.startsWith('//')
        ? `<base href="${escHtml(baseUrl)}/">` : '';
      html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Curriculum PDF</title>${safeBase}
<style>${safeStyles}
  body { background: white !important; color: black !important; -webkit-print-color-adjust: exact;
         font-family: "Times New Roman", Times, serif; }
  ::-webkit-scrollbar { display: none; }
</style></head>
<body>${stripUnsafeHtml(htmlContent)}</body></html>`;
      pdfFilename = 'Curriculum_Export.pdf';
    } else if (curriculumBookId) {
      return res.status(400).json({
        message: 'Exporting an uploaded curriculum book is no longer supported because it embedded '
          + 'the old book inside the generated one. Provide regulationId + departmentId to generate '
          + 'the curriculum book from structured data.',
      });
    } else {
      return res.status(400).json({ message: 'Provide regulationId (with departmentId) to generate the curriculum book.' });
    }

    const pdfBuffer = await renderPdfBuffer(html, footerData);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${pdfFilename}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    if (validation) {
      res.setHeader('X-Curriculum-Validation-Errors', String(validation.errors.length));
      res.setHeader('X-Curriculum-Validation-Warnings', String(validation.warnings.length));
    }
    return res.end(pdfBuffer);
  } catch (error) {
    return next(error);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  LIVE PREVIEW — HTML of the ditto book for regulationId + departmentId
// ─────────────────────────────────────────────────────────────────────────────
export const livePreview = async (req, res, next) => {
  try {
    const { regulationId, departmentId, curriculumBookId } = req.query;
    if (!regulationId) {
      return res.status(400).json({
        message: curriculumBookId
          ? 'Preview by curriculumBookId is no longer supported; provide regulationId + departmentId.'
          : 'Valid regulationId is required.',
      });
    }
    if (!mongoose.Types.ObjectId.isValid(regulationId)) {
      return res.status(400).json({ message: 'Invalid regulation ID' });
    }
    const facultyAccessError = await ensureFacultyPublishedAccess(req, regulationId, departmentId);
    if (facultyAccessError) return res.status(403).json({ message: facultyAccessError });
    const data = await loadCurriculumBookData(regulationId, departmentId);
    if (!data) return res.status(404).json({ message: 'Regulation not found' });
    return res.status(200).json({
      html: buildCurriculumBookHtml(data),
      footerLabel: footerLabelOf(data),
      validation: validateCurriculumBookData(data),
      message: 'Live preview generated',
    });
  } catch (error) {
    return next(error);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  EXPORT DOCX (existing service path, unchanged)
// ─────────────────────────────────────────────────────────────────────────────
export const exportDocx = async (req, res, next) => {
  try {
    const { regulationId, departmentId } = req.query;

    if (!regulationId || !mongoose.Types.ObjectId.isValid(regulationId)) {
      return res.status(400).json({ message: 'Invalid or missing regulationId query param.' });
    }

    const facultyAccessError = await ensureFacultyPublishedAccess(req, regulationId, departmentId);
    if (facultyAccessError) {
      return res.status(403).json({ message: facultyAccessError });
    }

    let dept = null;
    if (departmentId && mongoose.Types.ObjectId.isValid(departmentId)) {
      dept = await Department.findById(departmentId).lean();
    }

    const regulation = await Regulation.findOne({ _id: regulationId, isDeleted: { $ne: true } }).lean();
    if (!regulation) return res.status(404).json({ message: 'Regulation not found.' });

    // Resolve program info
    let programName = 'B. Tech. Four Year Degree Program';
    let programCode = 'B.Tech';
    let totalCredits = 160;
    if (regulation.programId) {
      try {
        const prog = await Program.findById(regulation.programId).lean();
        if (prog) {
          programName   = prog.degree || prog.name || programName;
          programCode   = prog.code   || programCode;
          totalCredits  = prog.totalCredits || totalCredits;
        }
      } catch (_) {}
    }

    const buffer = await generateCurriculumDocx({
      regulationId,
      departmentId: departmentId || null,
      departmentName:      dept?.name || 'Computer Science and Engineering',
      departmentCode:      dept?.code || 'CSE',
      programName,
      programCode,
      programTotalCredits: totalCredits,
    });

    const deptCode = dept?.code || 'CSE';
    const filename = `${regulation.code}_${deptCode}_CurriculumBook.docx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    return res.end(buffer);

  } catch (error) {
    return next(error);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
//  CREDIT SUMMARY — For live dashboard (unchanged)
// ─────────────────────────────────────────────────────────────────────────────
export const creditSummary = async (req, res, next) => {
  try {
    const { regulationId, departmentId } = req.query;
    if (!regulationId || !mongoose.Types.ObjectId.isValid(regulationId)) {
      return res.status(400).json({ message: 'Invalid regulation ID' });
    }

    const versions = await CourseVersion.find({ regulationId })
      .populate({ path: 'courseId', populate: { path: 'departmentId' } })
      .lean();

    const filtered = departmentId
      ? versions.filter(v => {
          const dId = String(v.courseId?.departmentId?._id || v.courseId?.departmentId || '');
          return dId === departmentId || v.category === 'UEC';
        })
      : versions;

    const categoryTotals = {};
    const semesterBreakdown = {};
    let fcCount = 0, icCount = 0, acCount = 0;
    let fcCredits = 0, icCredits = 0, acCredits = 0;

    const broadCategoryMapping = {
      'PC': 'MCC', 'PE': 'MCC', 'BSC': 'MCC', 'BS': 'MCC',
      'ESC': 'MCC', 'ES': 'MCC', 'HSMC': 'MCC', 'HS': 'MCC',
      'OE': 'MSC/UEC', 'MSC': 'MSC/UEC', 'UEC': 'MSC/UEC'
    };

    for (const v of filtered) {
      const rawCat = (v.category || 'MCC').toUpperCase();
      const cat = broadCategoryMapping[rawCat] || rawCat;
      const c = v.credits?.C || 0;
      categoryTotals[cat] = (categoryTotals[cat] || 0) + c;

      const sem = v.semester || 1;
      if (!semesterBreakdown[sem]) semesterBreakdown[sem] = { courses: [], credits: 0 };
      semesterBreakdown[sem].courses.push({ code: v.courseId?.code, title: v.courseId?.title, category: cat, credits: v.credits });
      semesterBreakdown[sem].credits += c;

      const level = getCourseLevelCode(v);
      if (level === 'FC') { fcCount++; fcCredits += c; }
      else if (level === 'IC') { icCount++; icCredits += c; }
      else { acCount++; acCredits += c; }
    }

    const grandTotal = Object.values(categoryTotals).reduce((s, v) => s + v, 0);

    return res.status(200).json({
      categoryTotals, grandTotal,
      fcCount, fcCredits, icCount, icCredits, acCount, acCredits,
      semesterBreakdown, totalCourses: filtered.length,
    });
  } catch (error) {
    return next(error);
  }
};
