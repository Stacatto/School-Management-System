import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import prisma from './config/database';

import { initSentry, setupSentryErrorHandler } from './utils/sentry';
import { gdprHeaders, auditConsent } from './middleware/gdpr';
import { auditMutations } from './middleware/auditLog';
import { metricsMiddleware, metricsHandler } from './utils/metrics';
import { errorHandler } from './middleware/errorHandler';
import { notFound } from './middleware/notFound';

// Routes
import authRoutes from './modules/auth/auth.routes';
import oauthRoutes from './modules/auth/oauth.routes';
import studentRoutes from './modules/students/student.routes';
import subjectRoutes from './modules/subjects/subject.routes';
import teacherRoutes from './modules/teachers/teacher.routes';
import classRoutes from './modules/classes/class.routes';
import attendanceRoutes from './modules/attendance/attendance.routes';
import examRoutes from './modules/exams/exam.routes';
import feeRoutes from './modules/fees/fee.routes';
import assignmentRoutes from './modules/assignments/assignment.routes';
import timetableRoutes from './modules/timetable/timetable.routes';
import notificationRoutes from './modules/notifications/notification.routes';
import libraryRoutes from './modules/library/library.routes';
import transportRoutes from './modules/transport/transport.routes';
import reportRoutes from './modules/reports/report.routes';
import messageRoutes from './modules/messages/message.routes';
import dashboardRoutes from './modules/dashboard/dashboard.routes';
import announcementRoutes from './modules/announcements/announcement.routes';
import elearningRoutes from './modules/elearning/elearning.routes';
import parentRoutes from './modules/parent/parent.routes';
import pushRoutes from './modules/push/push.routes';
import gdprRoutes from './modules/gdpr/gdpr.routes';
import auditRoutes from './modules/audit/audit.routes';

const app = express();

// Sentry must be first
initSentry(app);

// Security headers (GDPR + helmet)
app.use(helmet({ contentSecurityPolicy: process.env.NODE_ENV === 'production' }));
app.use(gdprHeaders);
const allowedOrigins = [
  ...(process.env.FRONTEND_URL || 'http://localhost:3000').split(','),
  ...(process.env.MOBILE_ORIGIN ? [process.env.MOBILE_ORIGIN] : []),
  // always allow localhost variants in development
  ...(process.env.NODE_ENV !== 'production'
    ? ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:3002', 'http://127.0.0.1:3000']
    : []),
].filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    // allow requests with no origin (curl, mobile apps, Postman)
    if (!origin) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
  exposedHeaders: ['Content-Disposition'],
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Auth-Transport'],
}));
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  // Render probes these read-only endpoints continuously; do not rate-limit health checks.
  skip: (req) => req.path === '/health' || req.path === '/ready',
}));

// Body parsing & compression
app.use(express.json({
  limit: '10mb',
  verify: (req, _res, buffer) => {
    (req as any).rawBody = Buffer.from(buffer);
  },
}));
app.use(express.urlencoded({ extended: true }));
app.use(compression());

// Authenticated school data must not be served from a browser or proxy cache after writes.
app.use((req, res, next) => {
  if (req.path.startsWith('/api/v1/')) {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  } else if (req.method === 'GET') {
    res.setHeader('Cache-Control', 'no-store');
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

// Logging + metrics
app.use(morgan('combined'));
app.use(metricsMiddleware);
app.use(auditConsent);
app.use(auditMutations);

// Health & metrics
app.get('/health', (_req, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() }));
app.get('/ready', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.status(200).json({ status: 'ready', checks: { database: 'ok' } });
  } catch {
    return res.status(503).json({ status: 'not_ready', checks: { database: 'unavailable' } });
  }
});
app.get('/metrics', metricsHandler);

// API routes
const api = '/api/v1';
app.use(`${api}/auth`, authRoutes);
app.use(`${api}/auth/oauth`, oauthRoutes);
app.use(`${api}/students`, studentRoutes);
app.use(`${api}/subjects`, subjectRoutes);
app.use(`${api}/teachers`, teacherRoutes);
app.use(`${api}/classes`, classRoutes);
app.use(`${api}/attendance`, attendanceRoutes);
app.use(`${api}/exams`, examRoutes);
app.use(`${api}/fees`, feeRoutes);
app.use(`${api}/assignments`, assignmentRoutes);
app.use(`${api}/timetable`, timetableRoutes);
app.use(`${api}/notifications`, notificationRoutes);
app.use(`${api}/push`, pushRoutes);
app.use(`${api}/library`, libraryRoutes);
app.use(`${api}/transport`, transportRoutes);
app.use(`${api}/reports`, reportRoutes);
app.use(`${api}/messages`, messageRoutes);
app.use(`${api}/dashboard`, dashboardRoutes);
app.use(`${api}/announcements`, announcementRoutes);
app.use(`${api}/elearning`, elearningRoutes);
app.use(`${api}/parent`, parentRoutes);
app.use(`${api}/gdpr`, gdprRoutes);
app.use(`${api}/audit-logs`, auditRoutes);

// Sentry v8 error handler (must be before custom error handler)
setupSentryErrorHandler(app);
app.use(notFound);
app.use(errorHandler);

export default app;
