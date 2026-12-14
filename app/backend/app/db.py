"""SQLite vrstva: připojení, schéma, jednoduché migrace.

Databáze je index + kanonický zdroj strukturovaných entit.
Prozaické texty (těla stránek) zůstávají v .md souborech — viz ingest/.
"""
import json
import sqlite3
import threading
import time
from pathlib import Path

from .basic_map import terrain_cell
from .config import DB_PATH

SCHEMA_VERSION = 1
_local = threading.local()

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS pages (
  path TEXT PRIMARY KEY,          -- relativní cesta v repu (02_Zeme/X.md)
  type TEXT NOT NULL DEFAULT 'stranka',
  folder TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  secret INTEGER NOT NULL DEFAULT 0,   -- tajne: true → jen admin/editor
  has_dm INTEGER NOT NULL DEFAULT 0,   -- obsahuje ## Pro DM
  plaintext TEXT NOT NULL DEFAULT '',
  toc TEXT NOT NULL DEFAULT '[]',      -- JSON [{level,title,slug}]
  meta TEXT NOT NULL DEFAULT '{}',     -- JSON frontmatter (mimo entitní klíč)
  mtime REAL NOT NULL DEFAULT 0,
  imported_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_pages_type ON pages(type);
CREATE INDEX IF NOT EXISTS idx_pages_folder ON pages(folder);

-- Fulltext nad hráčsky bezpečným textem (Pro DM sekce vynechané)
CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(path UNINDEXED, title, text);
-- Fulltext jen nad Pro DM sekcemi (dotazuje se pouze admin/editor)
CREATE VIRTUAL TABLE IF NOT EXISTS dm_fts USING fts5(path UNINDEXED, title, text);

CREATE TABLE IF NOT EXISTS links (
  src TEXT NOT NULL,              -- path zdrojové stránky
  dst TEXT NOT NULL,              -- path cílové stránky
  kind TEXT NOT NULL DEFAULT 'link', -- link | fm | mention
  PRIMARY KEY (src, dst, kind)
);
CREATE INDEX IF NOT EXISTS idx_links_dst ON links(dst);
CREATE INDEX IF NOT EXISTS idx_links_src ON links(src);

CREATE TABLE IF NOT EXISTS entities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  path TEXT UNIQUE NOT NULL,      -- zrcadlený .md soubor
  slug TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}',-- JSON (bývalá YAML hlavička)
  status TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_entities_type ON entities(type);
CREATE INDEX IF NOT EXISTS idx_entities_name ON entities(name);

CREATE VIRTUAL TABLE IF NOT EXISTS entities_fts USING fts5(id UNINDEXED, type UNINDEXED, name, data_text);

CREATE TABLE IF NOT EXISTS relations (
  subj INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  pred TEXT NOT NULL,             -- vladce|majitel|sidlo|clen|clenka|…
  obj INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (subj, pred, obj)
);
CREATE INDEX IF NOT EXISTS idx_rel_obj ON relations(obj);

CREATE TABLE IF NOT EXISTS battles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'priprava',
  kampan TEXT NOT NULL DEFAULT '',
  quest TEXT NOT NULL DEFAULT '',
  sezeni TEXT NOT NULL DEFAULT '',
  map_ref TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '{}',   -- kompletní JSON stavu boje
  version INTEGER NOT NULL DEFAULT 0,
  shared INTEGER NOT NULL DEFAULT 0,  -- živé sdílení hráčům
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS battle_maps (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  misto TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS basic_map_scenes (
  map_id TEXT PRIMARY KEY,
  tokens TEXT NOT NULL DEFAULT '[]',
  fixtures TEXT NOT NULL DEFAULT '{}',
  environment TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS map_places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nazev TEXT NOT NULL,
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  typ TEXT NOT NULL DEFAULT 'misto',
  jistota TEXT NOT NULL DEFAULT 'odhad',
  odkaz TEXT NOT NULL DEFAULT '',     -- path stránky
  pozn TEXT NOT NULL DEFAULT '',
  popisek TEXT NOT NULL DEFAULT '{}'  -- JSON {rot,box,styl}
);

CREATE TABLE IF NOT EXISTS map_geo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dataset TEXT NOT NULL,              -- svet | vodstvo | bojove_mapy
  key TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_map_geo_ds ON map_geo(dataset);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'player', -- admin|editor|player
  created_at TEXT NOT NULL DEFAULT '',
  disabled INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL DEFAULT '',
  expires REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS battle_intents (
  id TEXT PRIMARY KEY,
  battle_id TEXT NOT NULL REFERENCES battles(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('move','action','end_turn','death_save','reaction','roll')),
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled','applied')),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_battle_intents_scope ON battle_intents(battle_id,user_id,status);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  user TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit(ts);

CREATE TABLE IF NOT EXISTS heraldry (
  entity TEXT PRIMARY KEY,       -- path stránky
  data TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS music_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  video_id TEXT NOT NULL DEFAULT '',
  list_id TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
);

-- Knihovna pravidel (SRD + pravidla2024 + kouzla): čtení pro katalogy a odkazy
CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,            -- spell|monster|item|glossary|species|class|subclass|background|feat
  key TEXT NOT NULL,             -- unikátní klíč v rámci kind
  name TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  UNIQUE (kind, key)
);
CREATE INDEX IF NOT EXISTS idx_rules_kind ON rules(kind, name);

CREATE VIRTUAL TABLE IF NOT EXISTS rules_fts USING fts5(kind UNINDEXED, key UNINDEXED, name, text);

CREATE TABLE IF NOT EXISTS nav_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL DEFAULT '{}'
);

-- Obrazovky hráčů: promítaný obsah pro hráčské displeje
CREATE TABLE IF NOT EXISTS display_screens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT ''
);
"""


def connect() -> sqlite3.Connection:
    con = getattr(_local, "con", None)
    if con is None:
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        con = sqlite3.connect(str(DB_PATH), check_same_thread=False)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA journal_mode=WAL")
        con.execute("PRAGMA foreign_keys=ON")
        con.execute("PRAGMA busy_timeout=5000")
        _local.con = con
    return con


def init_schema() -> None:
    con = connect()
    con.executescript(SCHEMA)
    row = con.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
    if not row:
        con.execute("INSERT INTO meta(key,value) VALUES('schema_version',?)", (str(SCHEMA_VERSION),))
    columns = {column["name"] for column in con.execute("PRAGMA table_info(basic_map_scenes)")}
    for column in ("fixtures", "environment"):
        if column not in columns:
            con.execute(f"ALTER TABLE basic_map_scenes ADD COLUMN {column} TEXT NOT NULL DEFAULT '{{}}'")
    _migrate_basic_token_anchors(con)
    con.commit()


def _migrate_basic_token_anchors(con: sqlite3.Connection) -> None:
    rows = con.execute("""
        SELECT s.map_id,s.tokens,m.data
        FROM basic_map_scenes s JOIN battle_maps m ON s.map_id=m.id
    """)
    for row in rows:
        tokens = jload(row["tokens"], [])
        map_data = jload(row["data"])
        changed = False
        for token in tokens:
            if "x" in token and "y" in token:
                token["terrain"] = terrain_cell(map_data, token.pop("x"), token.pop("y"))
                changed = True
            if "image" in token:
                del token["image"]
                changed = True
        if changed:
            con.execute("UPDATE basic_map_scenes SET tokens=? WHERE map_id=?",
                        (jdump(tokens), row["map_id"]))


def tx():
    """Kontextový manager pro transakce."""
    con = connect()
    return con  # sqlite3.Connection už je context manager (commit/rollback)


def now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def jdump(v) -> str:
    return json.dumps(v, ensure_ascii=False, separators=(",", ":"))


def jload(s, default=None):
    try:
        return json.loads(s) if s else (default if default is not None else {})
    except (ValueError, TypeError):
        return default if default is not None else {}


def audit(user: str, action: str, target: str = "", detail: str = "") -> None:
    con = connect()
    con.execute("INSERT INTO audit(ts,user,action,target,detail) VALUES(?,?,?,?,?)",
                (now(), user, action, target, detail))
    con.commit()
