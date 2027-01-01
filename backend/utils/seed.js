import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

// Load env vars
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '..', '.env') });

import User from '../models/User.js';
import Program from '../models/Program.js';
import Department from '../models/Department.js';
import CourseCategory from '../models/CourseCategory.js';

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/obcpmp';

const seedDatabase = async () => {
  try {
    console.log(`[Seed] Connecting to MongoDB at ${MONGO_URI}...`);
    await mongoose.connect(MONGO_URI);
    console.log('[Seed] Connected successfully.');

    console.log('[Seed] Dropping database for a clean slate...');
    await mongoose.connection.db.dropDatabase();

    // 1. Create Program
    console.log('[Seed] Seeding Program...');
    const program = await Program.create({
      name: 'B.Tech',
      code: 'BTECH',
      description: 'Bachelor of Technology',
      degree: 'Undergraduate',
      duration: 4,
      numberOfSemesters: 8,
      totalCredits: 160,
      // Ditto R24 template cover / department-page / credit-division data
      address: 'Aditya Nagar, ADB Road, Surampalem - 533 437',
      applicableAY: '2024-25',
      ugPrograms: ['B. Tech in (Computer Science and Engineering)'],
      minorDegrees: [
        'Civil Engineering', 'Electrical and Electronics Engineering',
        'Mechanical Engineering', 'Electronics and Communication Engineering',
        'Petroleum Technology', 'Mining Engineering', 'Agricultural Engineering',
        'Entrepreneurship Development and Incubation'
      ].map((name, i) => ({ name, order: i + 1 })),
      minorStreams: [
        { name: 'Network Security' },
        { name: 'Machine Intelligence' },
        { name: 'Data Engineering' },
        { name: 'Mobile Application Development' },
        { name: 'Cyber Security industry integrated Program', note: '- L&T' },
        { name: 'Agile Methodology with DevOps Programming integrated Program', note: '- L&T' },
        { name: 'Cloud Infrastructure', note: '(Certification Programs - CISCO, Red hat, Oracle, AWS, Google & Microsoft)' },
        { name: 'Customer Relationship Management', note: '(Certification Programs - PEGA, Oracle, Microsoft & Salesforce)' }
      ].map((stream, i) => ({ ...stream, order: i + 1 })),
      creditDivision: [
        { code: 'MCC', name: 'Major Core Courses (MCC)', ugc: '80', credits: 81, order: 1 },
        { code: 'MSC/UEC', name: 'Minor Stream Courses (MSC)\n(or)\nUniversity Open Elective Courses (UEC)', ugc: '32', credits: 32, order: 2 },
        { code: 'MDC', name: 'Multidisciplinary Courses (MDC)', ugc: '9', credits: 9, order: 3 },
        { code: 'AEC', name: 'Ability Enhancement Courses (AEC)', ugc: '8', credits: 7, order: 4 },
        { code: 'SEC', name: 'Skill Enhancement Courses (SEC)', ugc: '9', credits: 9, order: 5 },
        { code: 'VAC', name: 'Value Added Courses (VAC)', ugc: '6-8', credits: 6, order: 6 },
        { code: 'SI', name: 'Summer Internships (SI)', ugc: '2-4', credits: 4, order: 7 },
        { code: 'PROJ', name: 'Full Semester Internship (PROJ)', ugc: '12', credits: 12, order: 8 },
        { code: 'MC', name: 'Mandatory Courses (MC)', ugc: '-', credits: 0, order: 9 }
      ]
    });

    // 2. Create Department
    console.log('[Seed] Seeding Department...');
    const department = await Department.create({
      name: 'Computer Science and Engineering',
      code: 'CSE',
      programId: program._id,
      description: 'Department of Computer Science and Engineering'
    });

    // 3. Create Default Users (One for each role)
    console.log('[Seed] Seeding Users...');
    const defaultPassword = 'password123'; // The pre-save hook in User model will hash this

    const users = await User.create([
      {
        name: 'System Administrator',
        email: 'admin@aditya.edu.in',
        password: defaultPassword,
        role: 'Admin',
        departmentId: department._id,
        programId: program._id
      },
      {
        name: 'CSE HOD',
        email: 'hod@aditya.edu.in',
        password: defaultPassword,
        role: 'HOD',
        departmentId: department._id,
        programId: program._id
      },
      {
        name: 'Curriculum Coordinator',
        email: 'coordinator@aditya.edu.in',
        password: defaultPassword,
        role: 'Coordinator',
        departmentId: department._id,
        programId: program._id
      },
      {
        name: 'Faculty Member',
        email: 'faculty@aditya.edu.in',
        password: defaultPassword,
        role: 'Faculty',
        departmentId: department._id,
        programId: program._id
      }
    ]);

    // Link HOD to Department
    department.hodId = users[1]._id;
    await department.save();

    // 4. Create Course Categories
    console.log('[Seed] Seeding Course Categories...');
    // R24 template categories (order/UGC/credits per Credit Division page).
    // NOTE: there is no seed_curriculum_r24.js in this copy; course-level R24
    // values verified from the template (e.g. Applied Chemistry 241CH002
    // L2 T0 P1 C3, Artificial Intelligence 241AI002 L2 T0 P1 C3, prereq DAP)
    // are encoded in utils/curriculumBookHtml.js buildSampleCurriculumBookData().
    const categories = [
      { code: 'MCC', name: 'Major Core Courses (MCC)', ugc: '80', credits: 81, order: 1 },
      { code: 'MSC', name: 'Minor Stream Courses (MSC)', ugc: '32', credits: 32, order: 2 },
      { code: 'UEC', name: 'University Open Elective Courses (UEC)', ugc: '32', credits: 32, order: 2 },
      { code: 'MDC', name: 'Multidisciplinary Courses (MDC)', ugc: '9', credits: 9, order: 3 },
      { code: 'AEC', name: 'Ability Enhancement Courses (AEC)', ugc: '8', credits: 7, order: 4 },
      { code: 'SEC', name: 'Skill Enhancement Courses (SEC)', ugc: '9', credits: 9, order: 5 },
      { code: 'VAC', name: 'Value Added Courses (VAC)', ugc: '6-8', credits: 6, order: 6 },
      { code: 'SI', name: 'Summer Internships (SI)', ugc: '2-4', credits: 4, order: 7 },
      { code: 'PROJ', name: 'Full Semester Internship (PROJ)', ugc: '12', credits: 12, order: 8 },
      { code: 'MC', name: 'Mandatory Courses (MC)', ugc: '-', credits: 0, order: 9 }
    ];
    await CourseCategory.create(categories);

    console.log('[Seed] Successfully seeded database!');
    console.log('--- Default Accounts ---');
    console.log('Admin:       admin@aditya.edu.in       / password123');
    console.log('HOD:         hod@aditya.edu.in         / password123');
    console.log('Coordinator: coordinator@aditya.edu.in / password123');
    console.log('Faculty:     faculty@aditya.edu.in     / password123');
    console.log('------------------------');

  } catch (error) {
    console.error('[Seed] Error during seeding:', error);
  } finally {
    await mongoose.connection.close();
    console.log('[Seed] Database connection closed.');
    process.exit(0);
  }
};

seedDatabase();
