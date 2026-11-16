#!/usr/bin/env python3
"""Build the hadith FTS5 database used by the search dialog.

The 9-book dataset is ~59 MB of JSON. Loading it into the webview and building
a Fuse index costs seconds and hundreds of megabytes, so the app ships an
optional SQLite database instead (falling back to JSON when it is missing).

Usage (from the repository root):
    python scripts/build-hadith-db.py
    python scripts/build-hadith-db.py --db path/to/hadith.sqlite --bench

The database is generated, not edited: the script recreates it from the JSON
sources every time. It is git-ignored like `dicts.sqlite`.
"""
from __future__ import annotations

import argparse
import json
import re
import sqlite3
import time
from pathlib import Path

BOOKS = [
    "abudawud",
    "ahmed",
    "bukhari",
    "darimi",
    "ibnmajah",
    "malik",
    "muslim",
    "nasai",
    "tirmidhi",
]

MARKS = re.compile("[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]")
ALEF = re.compile("[إأآٱا]")


def normalize(value: str) -> str:
    """Must match normalize_arabic() in src-tauri/src/lib.rs."""
    value = MARKS.sub("", value or "")
    value = ALEF.sub("ا", value)
    value = value.replace("ى", "ي").replace("ة", "ه").replace("ئ", "ي").replace("ؤ", "و")
    return " ".join(value.lower().split())


def build(db_path: Path, json_dir: Path) -> int:
    if db_path.exists():
        db_path.unlink()
    db_path.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA journal_mode=OFF")
    conn.execute("PRAGMA synchronous=OFF")
    conn.executescript(
        """
        CREATE TABLE books (
          key TEXT PRIMARY KEY,
          id INTEGER NOT NULL,
          title_ar TEXT NOT NULL,
          title_en TEXT NOT NULL,
          author_ar TEXT NOT NULL,
          author_en TEXT NOT NULL,
          length INTEGER NOT NULL
        );
        CREATE TABLE chapters (
          book_key TEXT NOT NULL,
          id INTEGER NOT NULL,
          arabic TEXT NOT NULL,
          english TEXT NOT NULL,
          PRIMARY KEY (book_key, id)
        );
        CREATE TABLE hadiths (
          id INTEGER PRIMARY KEY,
          book_key TEXT NOT NULL,
          id_in_book INTEGER NOT NULL,
          chapter_id INTEGER,
          arabic TEXT NOT NULL,
          english TEXT NOT NULL,
          arabic_norm TEXT NOT NULL,
          chapter_ar TEXT NOT NULL,
          chapter_en TEXT NOT NULL,
          chapter_norm TEXT NOT NULL
        );
        CREATE VIRTUAL TABLE hadiths_fts USING fts5(
          arabic_norm, chapter_norm, english,
          content='hadiths', content_rowid='id'
        );
        """
    )

    row_id = 0
    total = 0
    insert = """INSERT INTO hadiths
                  (id, book_key, id_in_book, chapter_id, arabic, english,
                   arabic_norm, chapter_ar, chapter_en, chapter_norm)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"""
    for key in BOOKS:
        path = json_dir / f"{key}.json"
        if not path.exists():
            raise SystemExit(f"missing hadith book: {path}")
        with path.open(encoding="utf-8") as fh:
            data = json.load(fh)

        meta = data["metadata"]
        conn.execute(
            "INSERT INTO books VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                key,
                meta["id"],
                meta["arabic"]["title"],
                meta["english"]["title"],
                meta["arabic"].get("author", ""),
                meta["english"].get("author", ""),
                meta.get("length", len(data["hadiths"])),
            ),
        )

        chapters = {chapter["id"]: chapter for chapter in data["chapters"] if chapter.get("id") is not None}
        conn.executemany(
            "INSERT INTO chapters VALUES (?, ?, ?, ?)",
            [
                (key, chapter["id"], chapter["arabic"], chapter.get("english", ""))
                for chapter in data["chapters"]
                if chapter.get("id") is not None
            ],
        )

        rows = []
        for hadith in data["hadiths"]:
            row_id += 1
            chapter = chapters.get(hadith["chapterId"], {})
            chapter_ar = chapter.get("arabic", "")
            chapter_en = chapter.get("english", "")
            arabic = hadith.get("arabic", "")
            english = (hadith.get("english") or {}).get("text", "")
            rows.append(
                (
                    row_id,
                    key,
                    hadith["idInBook"],
                    hadith["chapterId"],
                    arabic,
                    english,
                    normalize(arabic),
                    chapter_ar,
                    chapter_en,
                    normalize(chapter_ar),
                )
            )
        conn.executemany(insert, rows)
        total += len(rows)
        conn.commit()
        print(f"  {key:10} {len(rows):5} hadiths")

    conn.execute("INSERT INTO hadiths_fts(hadiths_fts) VALUES('rebuild')")
    conn.execute("ANALYZE")
    conn.commit()
    conn.close()
    return total


def benchmark(db_path: Path, iterations: int = 20) -> None:
    conn = sqlite3.connect(db_path)
    checks = [
        ("الصلاة", "arabic"),
        ("النية", "arabic"),
        ("الوحي", "chapter"),
        ("prayer", "english"),
    ]
    sql = """
        SELECT h.id FROM hadiths_fts
        JOIN hadiths h ON h.id = hadiths_fts.rowid
        WHERE hadiths_fts MATCH ?
        ORDER BY bm25(hadiths_fts, 10.0, 2.0, 1.0)
        LIMIT 80
    """
    print("Benchmark:")
    for query, label in checks:
        match = f'"{normalize(query)}"*'
        try:
            conn.execute(sql, (match,)).fetchall()  # warm
        except sqlite3.OperationalError as exc:
            print(f"  ! {query}: {exc}")
            continue
        start = time.perf_counter()
        for _ in range(iterations):
            rows = conn.execute(sql, (match,)).fetchall()
        elapsed = (time.perf_counter() - start) * 1000 / iterations
        print(f"  {label:8} {query:10} {elapsed:6.2f} ms ({len(rows)} hits)")
    conn.close()


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    ap = argparse.ArgumentParser(description="Build the hadith FTS5 database")
    ap.add_argument(
        "--db",
        default=str(root / "src-tauri" / "db" / "hadith.sqlite"),
        help="output database (default: src-tauri/db/hadith.sqlite)",
    )
    ap.add_argument(
        "--json",
        default=str(root / "docs" / "hadith-json-1.2.0" / "db" / "by_book" / "the_9_books"),
        help="directory with the 9 book JSON files",
    )
    ap.add_argument("--bench", action="store_true", help="benchmark after building")
    args = ap.parse_args()

    db = Path(args.db)
    started = time.perf_counter()
    print(f"Building hadith FTS5 database at {db} …")
    total = build(db, Path(args.json))
    size_mb = db.stat().st_size / (1024 * 1024)
    print(f"Done in {time.perf_counter() - started:.1f}s: {total} hadiths, {size_mb:.1f} MB")

    if args.bench:
        benchmark(db)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
