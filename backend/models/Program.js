import mongoose from 'mongoose';

const ProgramSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true }, // e.g., "Engineering" or "B.Tech"
  code: { type: String, required: true, unique: true, index: true }, // e.g., "BTECH", "MBA"
  description: { type: String },
  degree: { type: String, default: '' },
  duration: { type: Number, default: 4 },
  numberOfSemesters: { type: Number, default: 8 },
  totalCredits: { type: Number, default: 160 },
  vision: { type: String, default: '' },
  mission: { type: String, default: '' },
  // CODEx-added start: Stores program-wide curriculum book branding applied to every regulation under this program.
  curriculumBookTemplate: {
    coverTitle: { type: String, default: '' },
    coverSubtitle: { type: String, default: '' },
    coverNote: { type: String, default: '' },
    headerText: { type: String, default: '' },
    footerText: { type: String, default: '' },
    watermarkText: { type: String, default: '' }
  },
  // CODEx-added end
  outcomes: [{
    name: { type: String, required: true },
    isGlobal: { type: Boolean, default: false },
    isLocal: { type: Boolean, default: false },
    isMapped: { type: Boolean, default: false },
    items: [{
      code: { type: String, required: true },
      description: { type: String, required: true }
    }]
  }],

  // Curriculum-book (ditto template) metadata — all optional/additive.
  address: { type: String, default: '' },            // cover address line
  applicableAY: { type: String, default: '' },       // e.g. "2024-25"
  ugPrograms: [{ type: String }],                    // department page list
  minorDegrees: [{ name: { type: String }, order: { type: Number, default: 0 } }],
  minorStreams: [{                                   // offerings shown on dept page
    name: { type: String }, note: { type: String, default: '' }, // e.g. "- L&T", "(Certification Programs - ...)"
    order: { type: Number, default: 0 }
  }],
  creditDivision: [{                                 // Credit Division Category-wise rows
    code: { type: String }, name: { type: String },
    ugc: { type: String, default: '-' }, credits: { type: Number },
    order: { type: Number, default: 0 }
  }],
  abbreviations: [{                                  // abbreviation legend pages
    code: { type: String }, title: { type: String },
    group: { type: String, default: '' },            // FC / IC / AC / stream name
    order: { type: Number, default: 0 }
  }],
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

export default mongoose.model('Program', ProgramSchema);