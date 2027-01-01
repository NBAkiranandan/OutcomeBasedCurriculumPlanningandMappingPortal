import mongoose from 'mongoose';

const SyllabusUnitSchema = new mongoose.Schema({
  unitNumber: { type: Number, required: true },
  htmlContent: { type: String, default: '' },
  richTextContent: { type: String, default: '' },
  plainText: { type: String, default: '' },
  title: { type: String, default: '' },
  description: { type: String, default: '' },
  topics: [{ type: String }],
  topicsText: { type: String, default: '' }, // template topic paragraph (alternative to topics[])
  practice: [{ type: String }],              // template "Practice:" numbered list for this unit
  order: { type: Number, default: 0 },
  outcomes: { type: String, default: '' },
  hours: { type: Number, default: 0 },
  lastUpdated: { type: Date, default: Date.now }
});

const CourseOutcomeSchema = new mongoose.Schema({
  coCode: { type: String, required: true }, // CO1, CO2, CO3, CO4, CO5
  description: { type: String, required: true },
  bloomLevel: { type: String, required: true } // e.g. "K3 - Apply"
});

const TextbookSchema = new mongoose.Schema({
  title: { type: String, required: true },
  author: { type: String, default: '' },
  publisher: { type: String, default: '' },
  edition: { type: String, default: '' },
  isbn: { type: String, default: '' }
}, { _id: false });

const ReferenceMaterialSchema = new mongoose.Schema({
  title: { type: String, required: true },
  author: { type: String, default: '' },
  publisher: { type: String, default: '' },
  edition: { type: String, default: '' },
  isbn: { type: String, default: '' }
}, { _id: false });

const OnlineResourceSchema = new mongoose.Schema({
  url: { type: String, required: true },
  description: { type: String, default: '' }
}, { _id: false });

const CourseVersionSchema = new mongoose.Schema({
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  regulationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Regulation', required: true },
  semester: { type: Number, required: true, default: 1 },
  credits: {
    L: { type: Number, default: 3 }, // Lecture
    T: { type: Number, default: 0 }, // Tutorial
    P: { type: Number, default: 0 }, // Practical
    S: { type: Number, default: 0 }, // Skill/Session
    C: { type: Number, default: 3 }  // Total Credits
  },
  category: { 
    type: String, 
    default: 'PC' 
  }, // PC = Professional Core, etc.
  level: { 
    type: String, 
    enum: ['Foundation', 'Intermediate', 'Advanced'], 
    default: 'Foundation' 
  },
  courseLevel: { type: String, default: 'Foundation Courses - FC' },
  knowledgeLevel: { type: String, default: '' },
  objectives: [{ type: String }],
  prerequisites: [{ type: String }],
  description: { type: String, default: '' },
  offeredFor: [{ type: String }],
  status: { 
    type: String, 
    enum: ['Draft', 'Pending HOD', 'Pending Admin', 'Approved', 'Returned'], 
    default: 'Draft' 
  },
  assignedCoordinator: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  courseOutcomes: [CourseOutcomeSchema],
  
  // Matrix Mappings: Keys will be PO1..PO12 and PSO1..PSO3 with value 0, 1, 2, 3
  coPoMappings: [{
    coCode: { type: String, required: true },
    po: {
      type: Map,
      of: Number,
      default: {}
    }
  }],
  coPsoMappings: [{
    coCode: { type: String, required: true },
    pso: {
      type: Map,
      of: Number,
      default: {}
    }
  }],

  syllabusUnits: [SyllabusUnitSchema],
  
  labPracticals: [{
    experimentNo: { type: String },
    title: { type: String },
    hours: { type: Number },
    description: { type: String },
    toolsRequired: { type: String }
  }],
  
  miniProjects: [{
    title: { type: String },
    description: { type: String },
    outcomes: { type: String },
    technologies: { type: String },
    deliverables: { type: String }
  }],
  
  textbooks: [TextbookSchema],
  referenceMaterials: [ReferenceMaterialSchema],
  journals: [{ type: String }],
  onlineResources: [OnlineResourceSchema],
  
  cieSee: {
    cieMaxMarks: { type: Number, default: 50 },
    seeMaxMarks: { type: Number, default: 50 }, // 0 = no SEE (CIE 100 / - / 100)
    cieBreakup: { type: String },
    seeBreakup: { type: String },
    midExams: { type: Number, default: 0 },
    assignments: { type: Number, default: 0 },
    quiz: { type: Number, default: 0 },
    lab: { type: Number, default: 0 }
  },
  
  syllabusFormat: { 
    type: String, 
    enum: ['UNIT_BASED', 'CUSTOM_CONTENT'], 
    default: 'UNIT_BASED' 
  },
  customSyllabusContent: { 
    type: String, 
    default: null 
  },
  enableCOPO: { 
    type: Boolean, 
    default: true 
  },
  enableCOPSO: { 
    type: Boolean, 
    default: true 
  },

  // ── Ditto-template fields (all optional/additive; old records unaffected) ──
  commonTo: [{ type: String }],              // "(Common to CSE, IT, AIML & CSE (DS))"
  prerequisiteShortCode: { type: String, default: '' }, // e.g. "PPSC", "DAP", "-"
  offeredTo: [{ type: String }],             // UEC "Offered to Programs" column
  uecTheme: { type: String, default: '' },   // e.g. "AI & ML", "Sustainability"
  abbreviation: { type: String, default: '' }, // legend short code (falls back to Course.keyword)
  totalHours: { type: Number, default: null }, // semester table; derived L+T+2P when unset
  practice: [{ type: String }],              // Practice-only (lab) course experiments
  additionalPractice: [{ type: String }],    // template "Additional Practice:" list
  minorStreamMembership: [{                  // minor-stream membership + curated order
    streamCode: { type: String }, streamName: { type: String },
    order: { type: Number, default: 0 }
  }],
  order: { type: Number, default: 0 },           // general curated order
  categoryOrder: { type: Number, default: 0 },   // within category table
  semesterOrder: { type: Number, default: 0 },   // within semester table
  syllabusOrder: { type: Number, default: 0 },   // course-page order in the book
  streamOrder: { type: Number, default: 0 },     // within minor-stream table

  comments: { type: String, default: '' }, // Review/Return comments from HOD/Admin
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date }
}, { timestamps: true });

// A course version should be unique per course and regulation
CourseVersionSchema.index({ courseId: 1, regulationId: 1 }, { unique: true });

export default mongoose.model('CourseVersion', CourseVersionSchema);
