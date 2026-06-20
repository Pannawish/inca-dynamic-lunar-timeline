import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { parseCalendarFile } from './calendar.js';
import { processCivilRegistrationFile } from './processor.js';
import { ResultStore } from './storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const UPLOAD_DIR = path.join(ROOT_DIR, 'data', 'uploads');
const SAMPLE_CALENDAR_PATH = path.join(ROOT_DIR, 'complete_csv', 'Q1_Sample_Calendar_Complete_Sequence.csv');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  dest: UPLOAD_DIR,
  limits: {
    fileSize: 1024 * 1024 * 1024 * 2,
  },
});

function fileMeta(file) {
  return {
    name: file.originalname,
    size: file.size,
  };
}

function calendarPayload(calendarState) {
  if (!calendarState.index) {
    return { loaded: false };
  }

  return {
    loaded: true,
    fileName: calendarState.fileName,
    fileSize: calendarState.fileSize,
    loadedAt: calendarState.loadedAt,
    ...calendarState.meta,
  };
}

function sendError(res, status, message) {
  res.status(status).json({ error: message });
}

export function createApp({ store = new ResultStore(), includeClient = false } = {}) {
  const app = express();
  const activeJobs = new Map();
  const calendarState = {
    index: null,
    meta: null,
    fileName: null,
    fileSize: null,
    loadedAt: null,
  };

  app.use(express.json());

  app.get('/api/health', (req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/calendar', (req, res) => {
    res.json({ calendar: calendarPayload(calendarState) });
  });

  app.post('/api/calendar/sample', async (req, res) => {
    try {
      const stat = await fs.promises.stat(SAMPLE_CALENDAR_PATH);
      const parsed = await parseCalendarFile(SAMPLE_CALENDAR_PATH);
      calendarState.index = parsed.index;
      calendarState.meta = parsed.meta;
      calendarState.fileName = path.basename(SAMPLE_CALENDAR_PATH);
      calendarState.fileSize = stat.size;
      calendarState.loadedAt = new Date().toISOString();
      res.json({ calendar: calendarPayload(calendarState) });
    } catch (error) {
      sendError(res, 400, error.message);
    }
  });

  app.post('/api/calendar', upload.single('file'), async (req, res) => {
    if (!req.file) {
      sendError(res, 400, 'calendar.csv is required');
      return;
    }

    try {
      const parsed = await parseCalendarFile(req.file.path);
      calendarState.index = parsed.index;
      calendarState.meta = parsed.meta;
      calendarState.fileName = req.file.originalname;
      calendarState.fileSize = req.file.size;
      calendarState.loadedAt = new Date().toISOString();
      res.json({ calendar: calendarPayload(calendarState) });
    } catch (error) {
      sendError(res, 400, error.message);
    } finally {
      await fs.promises.unlink(req.file.path).catch(() => {});
    }
  });

  app.delete('/api/calendar', (req, res) => {
    calendarState.index = null;
    calendarState.meta = null;
    calendarState.fileName = null;
    calendarState.fileSize = null;
    calendarState.loadedAt = null;
    res.json({ calendar: calendarPayload(calendarState) });
  });

  app.post('/api/civil', (req, res, next) => {
    if (!calendarState.index) {
      sendError(res, 409, 'A valid calendar.csv must be loaded before civil-registration processing');
      return;
    }
    next();
  }, upload.single('file'), async (req, res) => {
    if (!req.file) {
      sendError(res, 400, 'civilregistration.csv is required');
      return;
    }

    const jobId = crypto.randomUUID();
    const controller = { cancelled: false };
    activeJobs.set(jobId, controller);
    const job = store.createJob({
      id: jobId,
      sourceName: req.file.originalname,
      fileSize: req.file.size,
    });

    processCivilRegistrationFile({
      jobId,
      filePath: req.file.path,
      calendar: calendarState.index,
      store,
      isCancelled: () => controller.cancelled,
    }).finally(() => {
      activeJobs.delete(jobId);
    });

    res.status(202).json({ job, file: fileMeta(req.file) });
  });

  app.get('/api/jobs/latest', (req, res) => {
    res.json({ job: store.getLatestJob() });
  });

  app.get('/api/jobs/:id', (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) {
      sendError(res, 404, 'Job not found');
      return;
    }
    res.json({ job });
  });

  app.delete('/api/jobs/:id', (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) {
      sendError(res, 404, 'Job not found');
      return;
    }

    const activeJob = activeJobs.get(req.params.id);
    if (activeJob && ['queued', 'processing'].includes(job.status)) {
      activeJob.cancelled = true;
      const updated = store.updateJob(req.params.id, { status: 'cancelling' });
      res.json({ job: updated });
      return;
    }

    store.deleteJob(req.params.id);
    res.json({ job: null });
  });

  app.delete('/api/jobs', (req, res) => {
    for (const controller of activeJobs.values()) {
      controller.cancelled = true;
    }
    store.clearAll();
    res.json({ ok: true });
  });

  app.get('/api/summary', (req, res) => {
    const job = req.query.jobId ? store.getJob(req.query.jobId) : store.getLatestJob();
    res.json({ summary: job });
  });

  app.get('/api/results', (req, res) => {
    const job = req.query.jobId ? store.getJob(req.query.jobId) : store.getLatestJob();
    if (!job) {
      res.json({ rows: [], total: 0, page: 1, pageSize: 100 });
      return;
    }

    const result = store.queryResults({
      jobId: job.id,
      page: req.query.page,
      pageSize: req.query.pageSize,
      sortBy: req.query.sortBy,
      sortDir: req.query.sortDir,
      valid: req.query.valid,
      q: req.query.q,
      errorType: req.query.errorType,
      birthYear: req.query.birthYear,
      birthMonth: req.query.birthMonth,
      deathYear: req.query.deathYear,
      deathMonth: req.query.deathMonth,
      ageDaysMin: req.query.ageDaysMin,
      ageDaysMax: req.query.ageDaysMax,
      ageYearsMin: req.query.ageYearsMin,
      ageYearsMax: req.query.ageYearsMax,
      ageMonthsMin: req.query.ageMonthsMin,
      ageMonthsMax: req.query.ageMonthsMax,
    });

    res.json({ ...result, job });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    sendError(res, 500, error.message || 'Internal server error');
  });

  if (includeClient) {
    app.locals.includeClient = true;
  }

  return { app, store, calendarState };
}

async function attachClient(app, server) {
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
    return;
  }

  const vite = await createViteServer({
    root: ROOT_DIR,
    appType: 'spa',
    server: {
      middlewareMode: true,
      hmr: { server },
    },
  });
  app.use(vite.middlewares);
}

async function listenWithFallback(server, preferredPort, attempts = 10) {
  for (let offset = 0; offset < attempts; offset += 1) {
    const port = preferredPort + offset;
    try {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          server.off('listening', onListening);
          reject(error);
        };
        const onListening = () => {
          server.off('error', onError);
          resolve();
        };

        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port);
      });
      return port;
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || process.env.PORT || offset === attempts - 1) {
        throw error;
      }
    }
  }

  throw new Error('Unable to find an available port');
}

export async function startServer() {
  const { app } = createApp({ includeClient: true });
  const server = http.createServer(app);
  await attachClient(app, server);
  const preferredPort = Number(process.env.PORT || 5173);
  const port = await listenWithFallback(server, preferredPort);
  console.log(`Local calendar age processor running at http://localhost:${port}`);
  return { app, server, port };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
