// Local database (SQLite built into Node). One file: data/minirc.db
// Only finished heats and their results are stored: driver names and, for imported drivers, their id.

import { DatabaseSync } from 'node:sqlite';

const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD in local time

export class Store {
  db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS heats (
        id INTEGER PRIMARY KEY, day TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, mode TEXT NOT NULL,
        finished_at TEXT NOT NULL, best_ms INTEGER, snapshot TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS heats_day ON heats(day);
      CREATE TABLE IF NOT EXISTS heat_results (
        id INTEGER PRIMARY KEY, heat_id INTEGER NOT NULL REFERENCES heats(id),
        driver TEXT NOT NULL, car_id TEXT NOT NULL, car_name TEXT NOT NULL, car_color TEXT NOT NULL,
        pos INTEGER NOT NULL, laps INTEGER NOT NULL, best_ms INTEGER, total_ms INTEGER, gap TEXT NOT NULL
      );
    `);
    // two-colour cars (added later: older files get the column, empty for their heats)
    const cols = this.db.prepare('PRAGMA table_info(heat_results)').all() as { name: string }[];
    if (!cols.some((c) => c.name === 'car_color2')) this.db.exec('ALTER TABLE heat_results ADD COLUMN car_color2 TEXT');
    // roster drivers' id in the origin system, to match results back to it (not part of /api/results)
    if (!cols.some((c) => c.name === 'driver_id')) this.db.exec('ALTER TABLE heat_results ADD COLUMN driver_id TEXT');
    if (!cols.some((c) => c.name === 'class_name')) this.db.exec('ALTER TABLE heat_results ADD COLUMN class_name TEXT');
    if (!cols.some((c) => c.name === 'car_number')) this.db.exec('ALTER TABLE heat_results ADD COLUMN car_number TEXT');
  }

  /** Stores a finished heat and one result row per driver. */
  saveHeat(snap: any) {
    const cfg = snap.config;
    const h = this.db.prepare('INSERT INTO heats (day, name, kind, mode, finished_at, best_ms, snapshot) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(today(), cfg.heatName, cfg.kind, cfg.mode, new Date().toISOString(), snap.raceBest?.ms ?? null, JSON.stringify(snap));
    const ins = this.db.prepare(`INSERT INTO heat_results (heat_id, driver, car_id, car_name, car_color, car_color2, pos, laps, best_ms, total_ms, gap, driver_id, class_name, car_number)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const s of snap.standings) {
      ins.run(h.lastInsertRowid, s.driver, s.carId, s.carName, s.color, s.color2 ?? null, s.pos, s.laps, s.bestLapMs ?? null, s.totalMs ?? null, JSON.stringify(s.gap),
        cfg.entries?.find((e: { carId: string }) => e.carId === s.carId)?.driverId ?? null, s.className ?? null, s.carNumber ?? s.carId);
    }
    return Number(h.lastInsertRowid);
  }

  /** Today's heats with results, newest first. */
  heatsOfDay(day = today()) {
    const heats = this.db.prepare(`SELECT id, name, kind, mode, finished_at AS finishedAt, best_ms AS bestMs, json_extract(snapshot, '$.config.rankBy') AS rankBy,
      json_extract(snapshot, '$.config.durationMs') AS durationMs, json_extract(snapshot, '$.config.laps') AS lapsToRun FROM heats WHERE day = ? ORDER BY id DESC`).all(day) as any[];
    const res = this.db.prepare(`SELECT id, driver, car_id AS carId, COALESCE(car_number, car_id) AS carNumber, car_name AS carName, car_color AS carColor, car_color2 AS carColor2,
      pos, laps, best_ms AS bestMs, total_ms AS totalMs, gap, class_name AS className FROM heat_results WHERE heat_id = ? ORDER BY pos`);
    return heats.map((h) => ({ ...h, results: (res.all(h.id) as any[]).map((r) => ({ ...r, gap: JSON.parse(r.gap) })) }));
  }
}
