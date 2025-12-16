import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '2mb' }));

const PORT = Number(process.env.PORT || 5177);
const DATA_DIR = process.env.INTERNSYNC_DATA_DIR
  ? path.resolve(process.env.INTERNSYNC_DATA_DIR)
  : path.join(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

function emptyStore() {
  return {
    version: 1,
    activeProfileId: null,
    profiles: {},
    workLogs: {},
    absences: {},
  };
}

async function ensureStoreFile() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(STORE_PATH);
  } catch {
    const initial = { rev: 0, updated_at: null, store: emptyStore() };
    await fs.writeFile(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
  }
}

async function readDb() {
  await ensureStoreFile();
  const raw = await fs.readFile(STORE_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object') {
    return { rev: 0, updated_at: null, store: emptyStore() };
  }
  const store = parsed.store && typeof parsed.store === 'object' ? parsed.store : emptyStore();
  return {
    rev: Number.isFinite(Number(parsed.rev)) ? Math.max(0, Math.floor(Number(parsed.rev))) : 0,
    updated_at: parsed.updated_at ?? null,
    store: {
      version: 1,
      activeProfileId: store.activeProfileId ?? null,
      profiles: store.profiles ?? {},
      workLogs: store.workLogs ?? {},
      absences: store.absences ?? {},
    },
  };
}

async function writeDb(next) {
  await ensureStoreFile();
  const tmpPath = STORE_PATH + '.tmp';
  await fs.writeFile(tmpPath, JSON.stringify(next, null, 2), 'utf8');
  await fs.rename(tmpPath, STORE_PATH);
}

app.get('/api/health', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, service: 'internsync', time: new Date().toISOString() });
});

app.get('/api/store', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const db = await readDb();
    res.json({
      ok: true,
      server: { rev: db.rev, updated_at: db.updated_at },
      store: db.store,
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: { code: 'SERVER_ERROR', message: String(e?.message || e) } });
  }
});

app.put('/api/store', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const expectedRev = req.body?.expected_rev;
    const expected = Number(expectedRev);
    if (!Number.isFinite(expected) || Math.floor(expected) !== expected) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_EXPECTED_REV', message: 'expected_rev must be an integer.' } });
      return;
    }

    const store = req.body?.store;
    if (!store || typeof store !== 'object' || Number(store.version) !== 1) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_STORE', message: 'store.version must be 1.' } });
      return;
    }

    const current = await readDb();
    if (current.rev !== expected) {
      res.status(409).json({
        ok: false,
        error: { code: 'REV_CONFLICT', message: 'Server has newer data.', server_rev: current.rev },
      });
      return;
    }

    const nextRev = current.rev + 1;
    const next = {
      rev: nextRev,
      updated_at: new Date().toISOString(),
      store: {
        version: 1,
        activeProfileId: store.activeProfileId ?? null,
        profiles: store.profiles ?? {},
        workLogs: store.workLogs ?? {},
        absences: store.absences ?? {},
      },
    };

    await writeDb(next);

    res.json({ ok: true, server: { rev: nextRev, updated_at: next.updated_at } });
  } catch (e) {
    res.status(500).json({ ok: false, error: { code: 'SERVER_ERROR', message: String(e?.message || e) } });
  }
});

// Serve the static app (so you open http://localhost:5177/index.html)
app.use(express.static(__dirname));

app.listen(PORT, () => {
  console.log(`InternSync server running on http://localhost:${PORT}`);
});
