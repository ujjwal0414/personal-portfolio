import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createUserWithUniqueSlug } from './user-slug.js';

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/v1/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false }));

const { Schema, model } = mongoose;
const userSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['admin', 'owner'], default: 'owner' },
}, { timestamps: true });
const profileSchema = new Schema({ owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true }, fullName: String, headline: String, bioText: String, location: String, avatarUrl: String, resumeDownloadUrl: String, socialLinks: [{ platform: String, url: String }], contactEmail: String, availabilityStatus: String }, { timestamps: true });
const projectSchema = new Schema({ owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true }, title: { type: String, required: true, trim: true, maxlength: 120 }, slug: { type: String, required: true, lowercase: true, trim: true }, tagline: String, description: String, techStack: [String], featured: { type: Boolean, default: false }, order: { type: Number, default: 0 }, year: String, demoUrl: String, githubUrl: String, thumbnailUrl: String, images: [String] }, { timestamps: true });
projectSchema.index({ owner: 1, slug: 1 }, { unique: true });
const experienceSchema = new Schema({ owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true }, company: String, role: String, location: String, startDate: String, endDate: String, isCurrentRole: Boolean, bulletPoints: [String], techUsed: [String], order: { type: Number, default: 0 } }, { timestamps: true });
const skillSchema = new Schema({ owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true }, category: String, name: { type: String, required: true }, proficiencyLevel: Schema.Types.Mixed, iconName: String, order: { type: Number, default: 0 } }, { timestamps: true });
const configSchema = new Schema({ owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true }, activeLayout: { type: String, enum: ['minimal-slate', 'dev-terminal', 'executive-grid', 'bento-modern'], default: 'minimal-slate' }, activeTheme: { type: String, enum: ['pure-white', 'slate-monochrome', 'warm-ivory', 'dark-obsidian'], default: 'warm-ivory' }, sectionVisibility: { hero: { type: Boolean, default: true }, about: { type: Boolean, default: true }, experience: { type: Boolean, default: true }, projects: { type: Boolean, default: true }, skills: { type: Boolean, default: true }, contact: { type: Boolean, default: true }, blog: { type: Boolean, default: false } }, customCSS: { type: String, default: '', maxlength: 10000 } }, { timestamps: true });
const User = model('User', userSchema), Profile = model('Profile', profileSchema), Project = model('Project', projectSchema), Experience = model('Experience', experienceSchema), Skill = model('Skill', skillSchema), UserConfig = model('UserConfig', configSchema);
const defaultConfig = () => ({ activeLayout: 'minimal-slate', activeTheme: 'warm-ivory', sectionVisibility: { hero: true, about: true, experience: true, projects: true, skills: true, contact: true, blog: false }, customCSS: '' });
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const slugify = value => String(value || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const reservedSlugs = new Set(['admin', 'api', 'assets', 'login', 'signup', 'register', 'favicon-ico', 'robots-txt', 'sitemap-xml']);
const validateSlug = value => /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(value) && !reservedSlugs.has(value);
const publicUser = user => ({ id: user.id, email: user.email, slug: user.slug });
const authenticate = (req, res, next) => {
  try { const token = req.get('authorization')?.replace(/^Bearer\s+/i, ''); if (!token) throw new Error('Missing token'); req.user = jwt.verify(token, process.env.JWT_SECRET); next(); }
  catch { return res.status(401).json({ message: 'Please sign in to continue' }); }
};
const ownerId = req => req.user.sub;
const portfolioFor = async user => {
  const owner = user._id;
  const [profile, projects, experience, skills, config] = await Promise.all([
    Profile.findOne({ owner }).lean(), Project.find({ owner }).sort({ order: 1, _id: 1 }).lean(),
    Experience.find({ owner }).sort({ order: 1, _id: -1 }).lean(), Skill.find({ owner }).sort({ order: 1, _id: 1 }).lean(), UserConfig.findOne({ owner }).lean(),
  ]);
  return { profile, projects, experience, skills, config: config || defaultConfig() };
};
const profileFields = ['fullName', 'headline', 'bioText', 'location', 'avatarUrl', 'resumeDownloadUrl', 'socialLinks', 'contactEmail', 'availabilityStatus'];

const healthCheck = (_req, res) => {
  const healthy = mongoose.connection.readyState === 1;
  res.set('Cache-Control', 'no-store');
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'unavailable' });
};
app.route('/api/v1/health').head(healthCheck).get(healthCheck);

app.post('/api/v1/auth/register', asyncRoute(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const slug = slugify(req.body.slug);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ message: 'Enter a valid email address' });
  if (password.length < 10) return res.status(400).json({ message: 'Password must be at least 10 characters' });
  if (!validateSlug(slug)) return res.status(400).json({ message: 'Choose a URL name using 1–40 letters, numbers or hyphens. It cannot be a reserved route.' });
  if (await User.exists({ email })) return res.status(409).json({ message: 'An account with this email already exists. Sign in instead.' });
  const user = await createUserWithUniqueSlug(User, { email, slug, passwordHash: await bcrypt.hash(password, 12), role: 'owner' });
  const token = jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.status(201).json({ token, expiresIn: 43200, user: publicUser(user) });
}));
app.post('/api/v1/auth/login', asyncRoute(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(), password = String(req.body.password || '');
  const user = await User.findOne({ email });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ message: 'Invalid email or password' });
  const token = jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.json({ token, expiresIn: 43200, user: publicUser(user) });
}));
app.get('/api/v1/auth/me', authenticate, asyncRoute(async (req, res) => {
  const user = await User.findById(ownerId(req));
  if (!user) return res.status(401).json({ message: 'Account not found' });
  res.json({ user: publicUser(user) });
}));
app.put('/api/v1/auth/slug', authenticate, asyncRoute(async (req, res) => {
  const slug = slugify(req.body.slug);
  if (!validateSlug(slug)) return res.status(400).json({ message: 'Choose a URL name using 1–40 letters, numbers or hyphens. It cannot be a reserved route.' });
  if (await User.exists({ slug, _id: { $ne: ownerId(req) } })) return res.status(409).json({ message: 'That portfolio URL is already in use' });
  const user = await User.findByIdAndUpdate(ownerId(req), { $set: { slug } }, { new: true, runValidators: true });
  if (!user) return res.status(404).json({ message: 'Account not found' });
  res.json({ user: publicUser(user) });
}));

app.get('/api/v1/portfolio', asyncRoute(async (_req, res) => {
  const user = await User.findOne().sort({ createdAt: 1 });
  if (!user) return res.json({ profile: null, projects: [], experience: [], skills: [], config: defaultConfig() });
  res.json(await portfolioFor(user));
}));
app.get('/api/v1/portfolio/:slug', asyncRoute(async (req, res) => {
  const user = await User.findOne({ slug: slugify(req.params.slug) });
  if (!user) return res.status(404).json({ message: 'Portfolio not found' });
  res.json(await portfolioFor(user));
}));
app.get('/api/v1/profile', authenticate, asyncRoute(async (req, res) => res.json(await Profile.findOne({ owner: ownerId(req) }).lean())));
app.put('/api/v1/profile', authenticate, asyncRoute(async (req, res) => {
  const body = Object.fromEntries(Object.entries(req.body).filter(([key]) => profileFields.includes(key)));
  const profile = await Profile.findOneAndUpdate({ owner: ownerId(req) }, { $set: body, $setOnInsert: { owner: ownerId(req) } }, { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true });
  res.json(profile);
}));

const collections = {
  projects: { model: Project, allowed: ['title', 'slug', 'tagline', 'description', 'techStack', 'featured', 'order', 'year', 'demoUrl', 'githubUrl', 'thumbnailUrl', 'images'] },
  experience: { model: Experience, allowed: ['company', 'role', 'location', 'startDate', 'endDate', 'isCurrentRole', 'bulletPoints', 'techUsed', 'order'] },
  skills: { model: Skill, allowed: ['category', 'name', 'proficiencyLevel', 'iconName', 'order'] },
};
for (const [name, { model: Collection, allowed }] of Object.entries(collections)) {
  app.get(`/api/v1/${name}`, authenticate, asyncRoute(async (req, res) => res.json(await Collection.find({ owner: ownerId(req) }).sort({ order: 1, _id: 1 }).lean())));
  app.put(`/api/v1/${name}`, authenticate, asyncRoute(async (req, res) => {
    const items = Array.isArray(req.body.items) ? req.body.items : [req.body];
    if (items.length > 300) return res.status(400).json({ message: 'Too many items' });
    const cleaned = items.map((item, index) => {
      const data = Object.fromEntries(Object.entries(item || {}).filter(([key]) => allowed.includes(key)));
      if (name === 'projects') { data.slug = slugify(data.slug || data.title) || `project-${index + 1}`; data.order = Number.isFinite(+data.order) ? +data.order : index; }
      if (name === 'experience' || name === 'skills') data.order = Number.isFinite(+data.order) ? +data.order : index;
      return { ...data, owner: ownerId(req) };
    });
    await Collection.deleteMany({ owner: ownerId(req) });
    if (cleaned.length) await Collection.insertMany(cleaned, { ordered: true });
    res.json(await Collection.find({ owner: ownerId(req) }).sort({ order: 1, _id: 1 }).lean());
  }));
}
app.get('/api/v1/config', authenticate, asyncRoute(async (req, res) => res.json((await UserConfig.findOne({ owner: ownerId(req) }).lean()) || defaultConfig())));
app.put('/api/v1/config', authenticate, asyncRoute(async (req, res) => {
  const { activeLayout, activeTheme, sectionVisibility, customCSS } = req.body;
  const safe = { ...(activeLayout && { activeLayout }), ...(activeTheme && { activeTheme }), ...(sectionVisibility && { sectionVisibility }), ...(typeof customCSS === 'string' && { customCSS }) };
  res.json(await UserConfig.findOneAndUpdate({ owner: ownerId(req) }, { $set: safe, $setOnInsert: { owner: ownerId(req) } }, { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }));
}));
app.put('/api/v1/import', authenticate, asyncRoute(async (req, res) => {
  const input = req.body || {};
  if (!input.profile || !Array.isArray(input.projects) || !Array.isArray(input.experience) || !Array.isArray(input.skills) || !input.config) return res.status(400).json({ message: 'Backup must include profile, projects, experience, skills and config' });
  const clean = (value, fields) => Object.fromEntries(Object.entries(value || {}).filter(([key]) => fields.includes(key)));
  await Profile.findOneAndUpdate({ owner: ownerId(req) }, { $set: clean(input.profile, profileFields), $setOnInsert: { owner: ownerId(req) } }, { upsert: true, new: true, runValidators: true });
  for (const [key, Collection, fields] of [['projects', Project, collections.projects.allowed], ['experience', Experience, collections.experience.allowed], ['skills', Skill, collections.skills.allowed]]) {
    const rows = input[key].slice(0, 300).map((item, index) => ({ ...clean(item, fields), ...(key === 'projects' ? { slug: slugify(item.slug || item.title) || `project-${index + 1}` } : {}), order: Number.isFinite(+item.order) ? +item.order : index, owner: ownerId(req) }));
    await Collection.deleteMany({ owner: ownerId(req) });
    if (rows.length) await Collection.insertMany(rows);
  }
  const c = input.config;
  await UserConfig.findOneAndUpdate({ owner: ownerId(req) }, { $set: { activeLayout: c.activeLayout, activeTheme: c.activeTheme, sectionVisibility: c.sectionVisibility, customCSS: typeof c.customCSS === 'string' ? c.customCSS : '' }, $setOnInsert: { owner: ownerId(req) } }, { upsert: true, new: true, runValidators: true });
  res.json({ message: 'Portfolio backup imported' });
}));
app.post('/api/v1/contact/:slug?', rateLimit({ windowMs: 60 * 60 * 1000, limit: 5 }), asyncRoute(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 100), email = String(req.body.email || '').trim().slice(0, 200), message = String(req.body.message || '').trim().slice(0, 3000);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !message) return res.status(400).json({ message: 'Please provide your name, a valid email and a message' });
  res.status(202).json({ message: 'Thanks for reaching out. Please email the portfolio owner directly.' });
}));
app.use('/api', (_req, res) => res.status(404).json({ message: 'API route not found' }));
app.use((err, _req, res, _next) => {
  console.error(err);
  const status = err.code === 11000 ? 409 : err.name === 'ValidationError' || err.name === 'CastError' ? 400 : 500;
  res.status(status).json({ message: status === 500 ? 'Something went wrong' : err.code === 11000 ? 'That value is already in use' : err.message });
});

const port = Number(process.env.PORT) || 5000;
async function migrateExistingPortfolio() {
  let user = process.env.ADMIN_EMAIL ? await User.findOne({ email: process.env.ADMIN_EMAIL.toLowerCase() }) : await User.findOne().sort({ createdAt: 1 });
  if (!user) return;
  if (!user.slug) {
    const profile = await Profile.findOne({ owner: { $exists: false } }).lean();
    const base = slugify(profile?.fullName || user.email.split('@')[0]) || 'portfolio';
    let slug = base, suffix = 2;
    while (await User.exists({ slug, _id: { $ne: user._id } })) slug = `${base.slice(0, 36)}-${suffix++}`;
    user.slug = slug;
    await user.save();
  }
  for (const Collection of [Profile, Project, Experience, Skill, UserConfig]) {
    await Collection.updateMany({ owner: { $exists: false } }, { $set: { owner: user._id } });
  }
  // Older deployments had a global unique project slug index. Remove that index
  // so each account can use the same project slug under its own owner scope.
  try {
    const indexes = await Project.collection.indexes();
    if (indexes.some(index => index.name === 'slug_1')) await Project.collection.dropIndex('slug_1');
  } catch (error) { if (error.code !== 27 && error.codeName !== 'IndexNotFound') throw error; }
}
async function start() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required');
  await mongoose.connect(process.env.MONGODB_URI);
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const email = process.env.ADMIN_EMAIL.toLowerCase();
    if (!await User.exists({ email })) {
      const passwordHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);
      const slug = slugify(email.split('@')[0]) || 'portfolio';
      let uniqueSlug = slug, suffix = 2;
      while (await User.exists({ slug: uniqueSlug })) uniqueSlug = `${slug.slice(0, 36)}-${suffix++}`;
      await User.create({ email, slug: uniqueSlug, passwordHash, role: 'admin' });
      console.log(`Created initial admin account: ${email} (/${uniqueSlug})`);
    }
  }
  await migrateExistingPortfolio();
  // Do not accept signups until the unique email and URL indexes are ready.
  await User.init();
  app.listen(port, () => console.log(`Folio API listening on ${port}`));
}
start().catch(error => { console.error('Could not start API:', error.message); process.exit(1); });
