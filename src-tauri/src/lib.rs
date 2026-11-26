mod workspace;

use rusqlite::Connection;
use serde::Serialize;
use spellbook::Dictionary;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use unicode_segmentation::UnicodeSegmentation;
use workspace::{write_atomic, WorkspaceRegistry};

type Ws<'a> = State<'a, WorkspaceRegistry>;

fn workspace_dir(app: &tauri::AppHandle) -> PathBuf {
    let data_dir = app
        .path()
        .app_data_dir()
        .expect("failed to resolve app data dir");
    data_dir.join("scientific-writer").join("workspace")
}

/// Source checkout root. Only meaningful in debug builds, where data files are
/// read straight from the repository instead of the bundle's resource dir.
#[cfg(debug_assertions)]
fn project_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("failed to resolve project root")
        .to_path_buf()
}

/// Resolve a bundled resource: `<resource_dir>/<bundled>` in production,
/// `<repo>/<dev_rel>` as a fallback in debug builds only.
fn resource_path(app: &tauri::AppHandle, bundled: &str, dev_rel: &str) -> PathBuf {
    let bundled_path = app.path().resource_dir().map(|d| d.join(bundled));
    if let Ok(p) = &bundled_path {
        if p.exists() {
            return p.clone();
        }
    }
    #[cfg(debug_assertions)]
    {
        let _ = bundled_path;
        project_root().join(dev_rel)
    }
    #[cfg(not(debug_assertions))]
    {
        let _ = dev_rel;
        bundled_path.unwrap_or_else(|_| PathBuf::from(bundled))
    }
}

/// Let the asset protocol (convertFileSrc) serve files from a trusted root.
fn allow_asset_dir(app: &tauri::AppHandle, dir: &Path) {
    let _ = app.asset_protocol_scope().allow_directory(dir, true);
}

// ── Workspace selection ───────────────────────────────────────────────

#[tauri::command]
fn get_workspace_dir(app: tauri::AppHandle, ws: Ws) -> Result<String, String> {
    let dir = workspace_dir(&app);
    fs::create_dir_all(&dir).map_err(|e| format!("mkdir: {}", e))?;
    if !ws.is_trusted(&dir) {
        ws.trust(&dir)?;
    }
    allow_asset_dir(&app, &dir);
    Ok(dir.to_string_lossy().to_string())
}

/// Native folder picker. The picked folder becomes a trusted workspace.
/// Returns `None` when the user cancels.
#[tauri::command]
async fn pick_workspace(app: tauri::AppHandle, ws: Ws<'_>) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("اختر مجلد مساحة العمل (المشروع)")
        .blocking_pick_folder();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    let canon = ws.trust(&path)?;
    allow_asset_dir(&app, &canon);
    Ok(Some(path.to_string_lossy().to_string()))
}

/// Open a workspace by path (recent list, saved setting). Already-trusted
/// folders open directly; anything else needs the user to confirm in a
/// native dialog, which page content cannot answer on the user's behalf.
#[tauri::command]
async fn open_workspace(app: tauri::AppHandle, ws: Ws<'_>, path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    if !p.is_absolute() || !p.is_dir() {
        return Err(format!("المجلد غير موجود: {}", path));
    }
    if !ws.is_trusted(&p) {
        let ok = app
            .dialog()
            .message(format!(
                "هل تريد منح التطبيق صلاحية القراءة والكتابة في هذا المجلد؟\n\n{}",
                path
            ))
            .title("فتح مساحة عمل")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("فتح".into(), "إلغاء".into()))
            .blocking_show();
        if !ok {
            return Err("ألغى المستخدم فتح مساحة العمل".into());
        }
        ws.trust(&p)?;
    }
    allow_asset_dir(&app, &p);
    Ok(path)
}

// ── File commands (all confined to trusted workspaces) ────────────────

/// Asset names must be a single file name: no separators, drive prefixes,
/// `..`, NUL, alternate data streams, or Windows device names.
fn validate_file_name(file_name: &str) -> Result<String, String> {
    if file_name.is_empty()
        || file_name.contains('\0')
        || file_name.contains(':')
        || file_name.contains('/')
        || file_name.contains('\\')
    {
        return Err("اسم ملف غير صالح".to_string());
    }

    let mut components = Path::new(file_name).components();
    let Some(Component::Normal(name)) = components.next() else {
        return Err("اسم ملف غير صالح".to_string());
    };
    if components.next().is_some() {
        return Err("اسم ملف غير صالح: يجب أن يكون اسمًا واحدًا بدون مسارات".to_string());
    }
    let name = name
        .to_str()
        .ok_or_else(|| "اسم ملف غير صالح".to_string())?;
    if name == "." || name == ".." || name != name.trim() || name.ends_with('.') {
        return Err("اسم ملف غير صالح".to_string());
    }
    if is_reserved_windows_name(name) {
        return Err("اسم ملف محجوز في النظام".to_string());
    }
    Ok(name.to_string())
}

fn is_reserved_windows_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name).to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.as_bytes()[3].is_ascii_digit()
            && stem.as_bytes()[3] != b'0')
}

#[tauri::command]
fn copy_file_to_assets(ws: Ws, workspace: String, file_name: String, data: Vec<u8>) -> Result<String, String> {
    let file_name = validate_file_name(&file_name)?;
    let assets_dir = ws.resolve(&workspace)?.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| format!("mkdir assets: {}", e))?;
    let dest = ws.resolve(&assets_dir.join(&file_name).to_string_lossy())?;
    write_atomic(&dest, &data)?;
    Ok(format!("assets/{}", file_name))
}

// ── Workspace fonts ({workspace}/fonts/, CL1) ─────────────────────────

/// Largest font file accepted (Nastaliq and CJK-heavy fonts run to ~20 MB).
const MAX_FONT_BYTES: usize = 32 * 1024 * 1024;

/// A font file must be a plain `.ttf`/`.otf` basename whose bytes start with
/// a TrueType (`00 01 00 00`, `true`) or CFF (`OTTO`) signature.
fn validate_font_file(file_name: &str, data: &[u8]) -> Result<String, String> {
    let name = validate_file_name(file_name)?;
    let lower = name.to_ascii_lowercase();
    if !(lower.ends_with(".ttf") || lower.ends_with(".otf")) {
        return Err("الخط يجب أن يكون ملف TTF أو OTF".to_string());
    }
    if data.len() > MAX_FONT_BYTES {
        return Err("ملف الخط أكبر من ٣٢ ميغابايت".to_string());
    }
    let sig = data.get(..4).unwrap_or(&[]);
    if !(sig == [0x00, 0x01, 0x00, 0x00] || sig == b"OTTO" || sig == b"true") {
        return Err("الملف ليس خطًا صالحًا (TTF/OTF)".to_string());
    }
    Ok(name)
}

/// Copy a font into `{workspace}/fonts/`. Returns its workspace-relative path.
#[tauri::command]
fn import_workspace_font(ws: Ws, workspace: String, file_name: String, data: Vec<u8>) -> Result<String, String> {
    let name = validate_font_file(&file_name, &data)?;
    let fonts_dir = ws.resolve(&workspace)?.join("fonts");
    fs::create_dir_all(&fonts_dir).map_err(|e| format!("mkdir fonts: {}", e))?;
    let dest = ws.resolve(&fonts_dir.join(&name).to_string_lossy())?;
    write_atomic(&dest, &data)?;
    Ok(format!("fonts/{}", name))
}

/// The bytes of `{workspace}/fonts/{file_name}`, checked to be a font. The
/// webview registers them with `new FontFace(…, bytes)`, so `font-src` in the
/// CSP needs no asset-protocol entry.
#[tauri::command]
async fn read_workspace_font(
    app: tauri::AppHandle,
    workspace: String,
    file_name: String,
) -> Result<tauri::ipc::Response, String> {
    let name = validate_file_name(&file_name)?;
    let registry = app.state::<WorkspaceRegistry>();
    let path = registry.resolve(&registry.resolve(&workspace)?.join("fonts").join(&name).to_string_lossy())?;
    let data = tauri::async_runtime::spawn_blocking(move || {
        let data = fs::read(&path).map_err(|e| format!("read font: {}", e))?;
        validate_font_file(&name, &data)?;
        Ok::<Vec<u8>, String>(data)
    })
    .await
    .map_err(|e| format!("read font task: {}", e))??;
    // raw IPC (not a JSON array): workspace fonts can be many megabytes
    Ok(tauri::ipc::Response::new(data))
}

fn list_files_in(dir: &Path) -> Result<Vec<String>, String> {
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut files = vec![];
    for entry in fs::read_dir(dir).map_err(|e| format!("read_dir: {}", e))? {
        let entry = entry.map_err(|e| format!("entry: {}", e))?;
        if entry.file_type().map_err(|e| format!("ftype: {}", e))?.is_file() {
            if let Some(name) = entry.file_name().to_str() {
                files.push(name.to_string());
            }
        }
    }
    files.sort();
    Ok(files)
}

#[tauri::command]
fn list_assets(ws: Ws, workspace: String) -> Result<Vec<String>, String> {
    list_files_in(&ws.resolve(&workspace)?.join("assets"))
}

/// List plain files directly inside `dir` (used for `.backups`).
#[tauri::command]
fn list_files(ws: Ws, dir: String) -> Result<Vec<String>, String> {
    list_files_in(&ws.resolve(&dir)?)
}

#[tauri::command]
fn read_text_file(ws: Ws, path: String) -> Result<String, String> {
    fs::read_to_string(ws.resolve(&path)?).map_err(|e| format!("read: {}", e))
}

#[tauri::command]
async fn read_binary_file(app: tauri::AppHandle, path: String) -> Result<Vec<u8>, String> {
    let path = app.state::<WorkspaceRegistry>().resolve(&path)?;
    tauri::async_runtime::spawn_blocking(move || {
        fs::read(&path).map_err(|e| format!("read binary: {}", e))
    })
    .await
    .map_err(|e| format!("read binary task: {}", e))?
}

#[tauri::command]
fn write_text_file(ws: Ws, path: String, content: String) -> Result<(), String> {
    let p = ws.resolve(&path)?;
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("mkdir parent: {}", e))?;
    }
    write_atomic(&p, content.as_bytes())
}

#[tauri::command]
fn create_dir(ws: Ws, path: String, recursive: bool) -> Result<(), String> {
    let p = ws.resolve(&path)?;
    if recursive {
        fs::create_dir_all(&p).map_err(|e| format!("mkdir: {}", e))
    } else {
        fs::create_dir(&p).map_err(|e| format!("mkdir: {}", e))
    }
}

#[tauri::command]
fn remove_file(ws: Ws, path: String) -> Result<(), String> {
    fs::remove_file(ws.resolve(&path)?).map_err(|e| format!("remove: {}", e))
}

#[tauri::command]
fn rename_file(ws: Ws, old_path: String, new_path: String) -> Result<(), String> {
    fs::rename(ws.resolve(&old_path)?, ws.resolve(&new_path)?).map_err(|e| format!("rename: {}", e))
}

#[tauri::command]
fn file_exists(ws: Ws, path: String) -> bool {
    ws.resolve(&path).map(|p| p.exists()).unwrap_or(false)
}

#[tauri::command]
fn copy_file(ws: Ws, src: String, dest: String) -> Result<(), String> {
    let src = ws.resolve(&src)?;
    let dest = ws.resolve(&dest)?;
    let data = fs::read(&src).map_err(|e| format!("read src: {}", e))?;
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("mkdir: {}", e))?;
    }
    write_atomic(&dest, &data)
}

fn pandoc_binary_names() -> &'static [&'static str] {
    if cfg!(windows) {
        &["pandoc.exe", "pandoc"]
    } else {
        &["pandoc", "pandoc.exe"]
    }
}

fn find_pandoc(app: &tauri::AppHandle) -> String {
    // Look next to the app executable and in the bundle resource dir first,
    // then fall back to PATH. Windows ships `pandoc.exe`; other platforms `pandoc`.
    let names = pandoc_binary_names();
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            dirs.push(dir.to_path_buf());
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        dirs.push(res_dir);
    }
    for dir in dirs {
        for name in names {
            let candidate = dir.join(name);
            if candidate.exists() {
                return candidate.to_string_lossy().to_string();
            }
        }
    }
    "pandoc".to_string()
}

fn normalize_export_format(format: &str) -> Result<String, String> {
    let normalized = format.to_ascii_lowercase();
    match normalized.as_str() {
        "docx" | "odt" | "epub" | "html" => Ok(normalized),
        _ => Err(format!("صيغة تصدير غير مدعومة: {}", format)),
    }
}

fn export_pandoc_blocking(
    pandoc_bin: String,
    workspace_path: PathBuf,
    in_path: PathBuf,
    out_path: PathBuf,
    markdown: String,
    pandoc_args: Vec<String>,
) -> Result<Vec<u8>, String> {
    use std::process::Command;

    fs::write(&in_path, &markdown).map_err(|e| format!("write md error: {}", e))?;

    let output = match Command::new(&pandoc_bin)
        .current_dir(&workspace_path)
        .arg(&in_path)
        .arg("-o")
        .arg(&out_path)
        .args(&pandoc_args)
        .output()
    {
        Ok(output) => output,
        Err(e) => {
            let _ = fs::remove_file(&in_path);
            return Err(format!(
                "تعذّر العثور على Pandoc. ثبّت Pandoc من https://pandoc.org/installing.html أو ضع pandoc.exe بجوار التطبيق. (خطأ: {})",
                e
            ));
        }
    };

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        let _ = fs::remove_file(&in_path);
        let _ = fs::remove_file(&out_path);
        return Err(format!("فشل Pandoc: {}", err));
    }

    let bytes = match fs::read(&out_path) {
        Ok(bytes) => bytes,
        Err(e) => {
            let _ = fs::remove_file(&in_path);
            let _ = fs::remove_file(&out_path);
            return Err(format!("read output error: {}", e));
        }
    };

    let _ = fs::remove_file(&in_path);
    let _ = fs::remove_file(&out_path);

    Ok(bytes)
}

/// Typst for PDF output (PB6): next to the app, in the bundle's resources, then PATH.
fn find_typst(app: &tauri::AppHandle) -> String {
    let names: &[&str] = if cfg!(windows) { &["typst.exe", "typst"] } else { &["typst", "typst.exe"] };
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            dirs.push(dir.to_path_buf());
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        dirs.push(res_dir);
    }
    for dir in dirs {
        for name in names {
            let candidate = dir.join(name);
            if candidate.exists() {
                return candidate.to_string_lossy().to_string();
            }
        }
    }
    "typst".to_string()
}

fn typst_pdf_blocking(typst_bin: String, workspace_path: PathBuf, font_dirs: Vec<PathBuf>, source: String) -> Result<Vec<u8>, String> {
    use std::process::Command;
    let in_path = workspace_path.join(".temp_export.typ");
    let out_path = workspace_path.join(".temp_export.pdf");
    fs::write(&in_path, &source).map_err(|e| format!("write typ error: {}", e))?;
    let mut cmd = Command::new(&typst_bin);
    cmd.current_dir(&workspace_path).arg("compile").arg("--root").arg(&workspace_path);
    for dir in font_dirs.iter().filter(|d| d.exists()) {
        cmd.arg("--font-path").arg(dir);
    }
    cmd.arg(&in_path).arg(&out_path);
    let output = match cmd.output() {
        Ok(o) => o,
        Err(e) => {
            let _ = fs::remove_file(&in_path);
            return Err(format!(
                "تعذّر العثور على Typst. ثبّت Typst من https://typst.app أو ضع typst.exe بجوار التطبيق، أو اطبع من عرض الصفحات. (خطأ: {})",
                e
            ));
        }
    };
    let _ = fs::remove_file(&in_path);
    if !output.status.success() {
        let _ = fs::remove_file(&out_path);
        return Err(format!("فشل Typst: {}", String::from_utf8_lossy(&output.stderr)));
    }
    let bytes = fs::read(&out_path).map_err(|e| format!("read pdf error: {}", e));
    let _ = fs::remove_file(&out_path);
    bytes
}

/// The note as PDF through Typst (PB6). `source` is the Typst exporter's output;
/// fonts come from the workspace's `fonts/` folder and the app's bundled fonts.
#[tauri::command]
async fn export_typst_pdf(app: tauri::AppHandle, workspace: String, source: String) -> Result<Vec<u8>, String> {
    let typst_bin = find_typst(&app);
    let ws_path = app.state::<WorkspaceRegistry>().resolve(&workspace)?;
    let mut font_dirs = vec![ws_path.join("fonts"), resource_path(&app, "fonts", "static/fonts")];
    // the dev fallback font folder has the WOFF2 web fonts only; Typst needs the OTF
    #[cfg(debug_assertions)]
    font_dirs.push(project_root().join("fonts-src/katib-math/dist"));
    tauri::async_runtime::spawn_blocking(move || typst_pdf_blocking(typst_bin, ws_path, font_dirs, source))
        .await
        .map_err(|e| format!("typst task error: {}", e))?
}

#[tauri::command]
async fn export_pandoc(
    app: tauri::AppHandle,
    workspace: String,
    markdown: String,
    format: String,
) -> Result<Vec<u8>, String> {
    let format = normalize_export_format(&format)?;
    let pandoc_bin = find_pandoc(&app);
    let ws_path = app.state::<WorkspaceRegistry>().resolve(&workspace)?;
    let in_path = ws_path.join(".temp_export.md");
    let out_path = ws_path.join(format!(".temp_export.{}", format));

    let mut pandoc_args: Vec<String> = vec![
        "-f".to_string(),
        "markdown+latex_macros+tex_math_dollars".to_string(),
    ];
    if format == "docx" {
        let rtl = markdown
            .lines()
            .any(|l| l.trim().eq_ignore_ascii_case("dir: rtl"));
        let lang = markdown
            .lines()
            .find_map(|l| l.trim().strip_prefix("lang:"))
            .map(|s| s.trim().trim_matches('"').trim_matches('\'').to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "ar".to_string());
        pandoc_args.push("-M".to_string());
        pandoc_args.push(format!("lang={}", lang));
        if rtl {
            pandoc_args.push("-M".to_string());
            pandoc_args.push("dir=rtl".to_string());
        }

        let reference = resource_path(
            &app,
            "reference.docx",
            "src-tauri/resources/reference.docx",
        );
        if reference.exists() {
            pandoc_args.push("--reference-doc".to_string());
            pandoc_args.push(reference.to_string_lossy().to_string());
        }

        let bib = ws_path.join("references.bib");
        if bib.exists() {
            pandoc_args.push("--citeproc".to_string());
            pandoc_args.push("--bibliography".to_string());
            pandoc_args.push(bib.to_string_lossy().to_string());
        }
    }

    tauri::async_runtime::spawn_blocking(move || {
        export_pandoc_blocking(pandoc_bin, ws_path, in_path, out_path, markdown, pandoc_args)
    })
    .await
    .map_err(|e| format!("export task: {}", e))?
}

// ── Hadith ────────────────────────────────────────────────────────────

const HADITH_BOOKS: &[&str] = &[
    "abudawud", "ahmed", "bukhari", "darimi", "ibnmajah", "malik", "muslim", "nasai", "tirmidhi",
];

#[tauri::command]
fn get_hadith_books() -> Vec<&'static str> {
    HADITH_BOOKS.to_vec()
}

#[tauri::command]
async fn read_hadith_book(app: tauri::AppHandle, book: String) -> Result<String, String> {
    if !HADITH_BOOKS.contains(&book.as_str()) {
        return Err(format!("unknown book: {}", book));
    }
    // Bundled as `hadith/<book>.json` (see tauri.conf.json bundle.resources).
    let path = resource_path(
        &app,
        &format!("hadith/{}.json", book),
        &format!("docs/hadith-json-1.2.0/db/by_book/the_9_books/{}.json", book),
    );
    tauri::async_runtime::spawn_blocking(move || {
        fs::read_to_string(&path).map_err(|e| format!("read hadith {:?}: {}", path, e))
    })
    .await
    .map_err(|e| format!("hadith task: {}", e))?
}

/// One SQLite connection shared by hadith FTS queries (opened on first use).
struct HadithState {
    conn: Mutex<Option<Connection>>,
}

fn hadith_db_path(app: &tauri::AppHandle) -> PathBuf {
    resource_path(app, "db/hadith.sqlite", "src-tauri/db/hadith.sqlite")
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HadithSearchResult {
    id: i64,
    id_in_book: i64,
    book_key: String,
    book_title: String,
    chapter: String,
    arabic: String,
    english: String,
}

#[derive(Serialize)]
struct HadithStatus {
    available: bool,
    total: usize,
    books: usize,
}

/// Build an FTS5 query: every normalized token is a quoted prefix, joined by AND.
/// Example: `"الصلاه"* AND "النيه"*`. Keep normalization in sync with
/// `scripts/build-hadith-db.py`.
fn hadith_match_query(query: &str) -> Option<String> {
    let normalized = normalize_arabic(query);
    let terms: Vec<String> = normalized
        .split_whitespace()
        .filter(|term| term.chars().count() >= 2)
        .map(|term| format!("\"{}\"*", term.replace('"', "\"\"")))
        .collect();
    if terms.is_empty() {
        None
    } else {
        Some(terms.join(" AND "))
    }
}

fn search_hadith_conn(
    conn: &Connection,
    query: &str,
    limit: usize,
) -> Result<Vec<HadithSearchResult>, String> {
    let Some(match_query) = hadith_match_query(query) else {
        return Ok(Vec::new());
    };
    let limit = limit.clamp(1, 200) as i64;
    let mut stmt = conn
        .prepare(
            "SELECT h.id, h.id_in_book, h.book_key, b.title_ar, \
                    COALESCE(NULLIF(h.chapter_ar, ''), h.chapter_en, ''), h.arabic, h.english \
             FROM hadiths_fts \
             JOIN hadiths h ON h.id = hadiths_fts.rowid \
             JOIN books b ON b.key = h.book_key \
             WHERE hadiths_fts MATCH ?1 \
             ORDER BY bm25(hadiths_fts, 10.0, 2.0, 1.0), h.id \
             LIMIT ?2",
        )
        .map_err(|e| format!("prepare hadith search: {}", e))?;
    let rows = stmt
        .query_map(rusqlite::params![match_query, limit], |row| {
            Ok(HadithSearchResult {
                id: row.get(0)?,
                id_in_book: row.get(1)?,
                book_key: row.get(2)?,
                book_title: row.get(3)?,
                chapter: row.get(4)?,
                arabic: row.get(5)?,
                english: row.get(6)?,
            })
        })
        .map_err(|e| format!("query hadith: {}", e))?;

    let mut results = Vec::new();
    for row in rows {
        results.push(row.map_err(|e| format!("hadith row: {}", e))?);
    }
    Ok(results)
}

fn hadith_status_conn(conn: &Connection) -> HadithStatus {
    let count = |sql: &str| -> usize {
        conn.query_row(sql, [], |row| row.get::<_, i64>(0))
            .unwrap_or(0) as usize
    };
    HadithStatus {
        available: true,
        total: count("SELECT count(*) FROM hadiths"),
        books: count("SELECT count(*) FROM books"),
    }
}

/// Run `f` with the pooled connection. Missing database files are an error, so
/// the frontend can fall back to the bundled JSON books.
fn with_hadith_conn<T>(
    app: &tauri::AppHandle,
    f: impl FnOnce(&Connection) -> Result<T, String>,
) -> Result<T, String> {
    let state = app.state::<HadithState>();
    let mut guard = state.conn.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        let path = hadith_db_path(app);
        if !path.exists() {
            return Err(format!("hadith database not found: {}", path.display()));
        }
        let conn = Connection::open(&path)
            .map_err(|e| format!("open hadith db {:?}: {}", path, e))?;
        *guard = Some(conn);
    }
    f(guard.as_ref().unwrap())
}

fn hadith_status_blocking(app: &tauri::AppHandle) -> HadithStatus {
    with_hadith_conn(app, |conn| Ok(hadith_status_conn(conn))).unwrap_or(HadithStatus {
        available: false,
        total: 0,
        books: 0,
    })
}

/// `true` + row count when the optional FTS database is present.
#[tauri::command]
async fn get_hadith_status(app: tauri::AppHandle) -> HadithStatus {
    tauri::async_runtime::spawn_blocking(move || hadith_status_blocking(&app))
        .await
        .unwrap_or(HadithStatus { available: false, total: 0, books: 0 })
}

#[tauri::command]
async fn search_hadith(
    app: tauri::AppHandle,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<HadithSearchResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_hadith_conn(&app, |conn| {
            search_hadith_conn(conn, &query, limit.unwrap_or(80))
        })
    })
    .await
    .map_err(|e| format!("hadith task: {}", e))?
}

// ── Arabic dictionary lookup ──────────────────────────────────────────

#[derive(Serialize)]
struct DictEntry {
    word: String,
    meanings: String,
    dict_name: String,
    dict_ar: String,
}

/// One SQLite connection shared by every dictionary query (opened on first use).
struct DictState {
    conn: Mutex<Option<Connection>>,
}

const DICTS: &[(&str, &str, &str, &str)] = &[
    // (table, arabic_name, english_name, group)
    ("lisanularab", "لسان العرب", "Lisan al-Arab", "ar"),
    ("mujamul_wasith", "الوسيط", "Al-Waseet", "ar"),
    ("mujamul_shihah", "مختار الصحاح", "Mukhtar al-Sihah", "ar"),
    ("maqayeesul_luga", "مقاييس اللغة", "Maqayis al-Lugha", "ar"),
    ("mufradat_alfajul_quran", "مفردات القرآن", "Mufradat al-Quran", "ar"),
    ("mujamul_ghoni", "الغني", "Al-Ghani", "ar"),
    ("mujamul_muashiroh", "المعاصرة", "Al-Muashirah", "ar"),
    ("mujamul_muhith", "المحيط", "Al-Muhit", "ar"),
    ("hanswehr", "هانز", "Hans Wehr", "ar_en"),
    ("lanelexcon", "لين", "Lane's Lexicon", "ar_en"),
];

fn dict_db_path(app: &tauri::AppHandle) -> PathBuf {
    resource_path(app, "db/dicts.sqlite", "src-tauri/db/dicts.sqlite")
}

/// Normalize Arabic for dictionary lookup. Keep in sync with
/// `scripts/build-dict-fts.py` (the script fills `word_norm`/`root_norm`).
fn normalize_arabic(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if matches!(c, '\u{064B}'..='\u{065F}' | '\u{0670}' | '\u{0640}' | '\u{06D6}'..='\u{06ED}') {
            continue;
        }
        let mapped = match c {
            'إ' | 'أ' | 'آ' | 'ٱ' | 'ا' => 'ا',
            'ى' => 'ي',
            'ة' => 'ه',
            'ئ' => 'ي',
            'ؤ' => 'و',
            other => other,
        };
        for lower in mapped.to_lowercase() {
            out.push(lower);
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn table_exists(conn: &Connection, name: &str) -> bool {
    conn.query_row(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1",
        [name],
        |_| Ok(()),
    )
    .is_ok()
}

fn dict_entry(table: &str, word: String, meanings: String) -> DictEntry {
    let (_, dict_ar, dict_en, _) = DICTS
        .iter()
        .find(|(t, _, _, _)| *t == table)
        .unwrap_or(&("", "", "", ""));
    DictEntry {
        word,
        meanings,
        dict_name: dict_en.to_string(),
        dict_ar: dict_ar.to_string(),
    }
}

fn search_dict_fts(
    conn: &Connection,
    query: &str,
    dict_table: &str,
    search_by_root: bool,
) -> Result<Vec<DictEntry>, String> {
    let normalized = normalize_arabic(query);
    if normalized.is_empty() {
        return Ok(Vec::new());
    }
    let (col, extra) = match (dict_table, search_by_root) {
        ("mujamul_ghoni", true) => ("root_norm", ""),
        ("hanswehr", true) | ("lanelexcon", true) => ("word_norm", "AND d.is_root = 1"),
        (_, true) => ("word_norm", ""),
        (_, false) => ("word_norm", ""),
    };
    let sql = format!(
        "SELECT d.word, d.meanings FROM \"{}\" d JOIN \"{}_fts\" f ON f.rowid = d.id \
         WHERE f.\"{}\" MATCH ?1 {} ORDER BY d.word LIMIT 30",
        dict_table, dict_table, col, extra
    );
    let pattern = format!("\"{}\"*", normalized.replace('"', "\"\""));
    let mut stmt = conn.prepare(&sql).map_err(|e| format!("prepare: {}", e))?;
    let rows = stmt
        .query_map([&pattern], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|e| format!("query: {}", e))?;
    let mut results = Vec::new();
    for row in rows {
        let (word, meanings) = row.map_err(|e| format!("row: {}", e))?;
        results.push(dict_entry(dict_table, word, meanings));
    }
    Ok(results)
}

fn search_dict_like(
    conn: &Connection,
    query: &str,
    dict_table: &str,
    search_by_root: bool,
) -> Result<Vec<DictEntry>, String> {
    let (col, extra) = match (dict_table, search_by_root) {
        ("mujamul_ghoni", true) => ("root", ""),
        ("hanswehr", true) => ("word", "AND is_root = 1"),
        ("lanelexcon", true) => ("word", "AND is_root = 1"),
        (_, true) => ("word", ""), // for lisan, maqayees, mufradat, word IS root
        (_, false) => ("word", ""),
    };
    let sql = format!(
        "SELECT word, meanings FROM \"{}\" WHERE {} LIKE ?1 {} ORDER BY word LIMIT 30",
        dict_table, col, extra
    );
    let pattern = format!("%{}%", query);
    let mut stmt = conn.prepare(&sql).map_err(|e| format!("prepare: {}", e))?;
    let rows = stmt
        .query_map([&pattern], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|e| format!("query: {}", e))?;
    let mut results = Vec::new();
    for row in rows {
        let (word, meanings) = row.map_err(|e| format!("row: {}", e))?;
        results.push(dict_entry(dict_table, word, meanings));
    }
    Ok(results)
}

/// Search a word/root. Uses the normalized FTS5 index when it exists, with a
/// LIKE fallback for databases that have not run `scripts/build-dict-fts.py` yet.
fn search_dict(
    conn: &Connection,
    query: &str,
    dict_table: &str,
    search_by_root: bool,
) -> Result<Vec<DictEntry>, String> {
    let fts = format!("{}_fts", dict_table);
    if table_exists(conn, &fts) {
        if let Ok(results) = search_dict_fts(conn, query, dict_table, search_by_root) {
            return Ok(results);
        }
    }
    search_dict_like(conn, query, dict_table, search_by_root)
}

fn search_dictionary_blocking(
    app: &tauri::AppHandle,
    query: &str,
    dict_table: Option<&str>,
    search_mode: Option<&str>,
    dict_group: Option<&str>,
) -> Result<Vec<DictEntry>, String> {
    let state = app.state::<DictState>();
    let mut guard = state.conn.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        let path = dict_db_path(app);
        let conn = Connection::open(&path).map_err(|e| format!("open db {:?}: {}", path, e))?;
        *guard = Some(conn);
    }
    let conn = guard.as_ref().unwrap();

    let search_by_root = search_mode == Some("root");

    let dicts: Vec<&(&str, &str, &str, &str)> = match dict_table {
        Some(table) => {
            let matched: Vec<_> = DICTS.iter().filter(|(t, _, _, _)| *t == table).collect();
            if matched.is_empty() {
                return Err(format!("unknown dictionary: {}", table));
            }
            matched
        }
        None => match dict_group.unwrap_or("all") {
            "ar" => DICTS.iter().filter(|(_, _, _, g)| *g == "ar").collect(),
            "ar_en" => DICTS.iter().filter(|(_, _, _, g)| *g == "ar_en").collect(),
            _ => DICTS.iter().collect(),
        },
    };

    let mut all = Vec::new();
    for (table, _, _, _) in dicts {
        let results = search_dict(conn, query, table, search_by_root)?;
        all.extend(results);
    }
    all.sort_by(|a, b| a.word.cmp(&b.word));
    all.truncate(60);
    Ok(all)
}

#[tauri::command]
async fn search_dictionary(
    app: tauri::AppHandle,
    query: String,
    dict_table: Option<String>,
    search_mode: Option<String>,   // "word" | "root", default "word"
    dict_group: Option<String>,    // "all" | "ar" | "ar_en", default "all"
) -> Result<Vec<DictEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        search_dictionary_blocking(
            &app,
            &query,
            dict_table.as_deref(),
            search_mode.as_deref(),
            dict_group.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("dictionary task: {}", e))?
}

#[tauri::command]
fn list_dictionaries() -> Vec<serde_json::Value> {
    DICTS.iter()
        .map(|(table, ar, en, group)| {
            serde_json::json!({
                "table": table,
                "ar": ar,
                "en": en,
                "group": group,
            })
        })
        .collect()
}

// ── Hunspell spellcheck ──────────────────────────────────────────────

struct SpellcheckState {
    dict: Mutex<Option<Dictionary<spellbook::DefaultHashBuilder>>>,
}

fn hunspell_dir(app: &tauri::AppHandle) -> PathBuf {
    resource_path(app, "hunspell", "src-tauri/resources/hunspell")
}

fn load_dictionary(app: &tauri::AppHandle) -> Result<Dictionary<spellbook::DefaultHashBuilder>, String> {
    let dir = hunspell_dir(app);
    let dic_path = dir.join("ar.dic");
    let aff_path = dir.join("ar.aff");

    let dic_str = fs::read_to_string(&dic_path)
        .map_err(|e| format!("فشل قراءة ملف القاموس: {}", e))?;
    let aff_str = fs::read_to_string(&aff_path)
        .map_err(|e| format!("فشل قراءة ملف الصرف: {}", e))?;

    Dictionary::new(&aff_str, &dic_str)
        .map_err(|e| format!("فشل تحميل المدقق الإملائي: {}", e))
}

fn check_spelling_blocking(app: &tauri::AppHandle, text: &str) -> Result<Vec<SpellError>, String> {
    let state = app.state::<SpellcheckState>();
    let mut guard = state.dict.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        *guard = Some(load_dictionary(app)?);
    }
    let dict = guard.as_ref().unwrap();

    let mut results: Vec<SpellError> = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for token in tokenize_arabic_words(text) {
        if !seen.insert(token.normalized.clone()) {
            continue;
        }
        if !dict.check(&token.normalized) {
            let mut suggestions = Vec::new();
            dict.suggest(&token.normalized, &mut suggestions);
            suggestions.truncate(5);
            results.push(SpellError {
                word: token.word,
                start: token.start,
                end: token.end,
                suggestions,
            });
        }
    }

    Ok(results)
}

/** Remove tashkeel, dagger alif and tatweel before asking Hunspell. */
fn strip_arabic_marks(word: &str) -> String {
    word.chars()
        .filter(|c| !matches!(*c, '\u{064B}'..='\u{065F}' | '\u{0670}' | '\u{0640}'))
        .collect()
}

#[derive(Debug, Clone)]
struct SpellToken {
    /** Original text, including diacritics. */
    word: String,
    /** Tashkeel-stripped form sent to Hunspell. */
    normalized: String,
    /** UTF-16 offsets (compatible with the webview textarea). */
    start: usize,
    end: usize,
}

fn tokenize_arabic_words(text: &str) -> Vec<SpellToken> {
    let mut out = Vec::new();
    for (byte_start, word) in text.unicode_word_indices() {
        let normalized = strip_arabic_marks(word);
        if normalized.chars().count() < 2 {
            continue;
        }
        if !normalized
            .chars()
            .any(|c| ('\u{0600}'..='\u{06FF}').contains(&c) && c.is_alphabetic())
        {
            continue;
        }
        let start = text[..byte_start].encode_utf16().count();
        let end = start + word.encode_utf16().count();
        out.push(SpellToken {
            word: word.to_string(),
            normalized,
            start,
            end,
        });
    }
    out
}

#[tauri::command]
async fn check_spelling(app: tauri::AppHandle, text: String) -> Result<Vec<SpellError>, String> {
    tauri::async_runtime::spawn_blocking(move || check_spelling_blocking(&app, &text))
        .await
        .map_err(|e| format!("spellcheck task: {}", e))?
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
struct SpellError {
    word: String,
    start: usize,
    end: usize,
    suggestions: Vec<String>,
}

// ── Hunspell spellcheck end ──────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(SpellcheckState { dict: Mutex::new(None) })
        .manage(DictState { conn: Mutex::new(None) })
        .manage(HadithState { conn: Mutex::new(None) })
        .setup(|app| {
            let handle = app.handle();
            let default_ws = workspace_dir(handle);
            let _ = fs::create_dir_all(&default_ws);
            let store = handle
                .path()
                .app_config_dir()
                .map_err(|e| format!("config dir: {}", e))?
                .join("trusted-workspaces.json");
            let registry = WorkspaceRegistry::load(store, &default_ws);
            for root in registry.roots() {
                allow_asset_dir(handle, &root);
            }
            app.manage(registry);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_workspace_dir,
            pick_workspace,
            open_workspace,
            list_files,
            read_text_file,
            read_binary_file,
            write_text_file,
            create_dir,
            remove_file,
            rename_file,
            file_exists,
            export_pandoc,
            export_typst_pdf,
            copy_file,
            copy_file_to_assets,
            list_assets,
            import_workspace_font,
            read_workspace_font,
            get_hadith_books,
            read_hadith_book,
            get_hadith_status,
            search_hadith,
            search_dictionary,
            list_dictionaries,
            check_spelling,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_asset_file_names() {
        assert_eq!(validate_file_name("image.png").unwrap(), "image.png");
        assert_eq!(validate_file_name("صورة-1.png").unwrap(), "صورة-1.png");
        assert_eq!(validate_file_name(".hidden").unwrap(), ".hidden");

        for bad in [
            "",
            ".",
            "..",
            "../x",
            "a/b.png",
            "a\\b.png",
            "/abs.png",
            "C:\\x.png",
            "C:x.png",
            "stream:name",
            "bad\0name",
            "trailing.",
            " leading",
            "trailing ",
        ] {
            assert!(validate_file_name(bad).is_err(), "accepted {bad:?}");
        }
    }

    #[test]
    fn validates_font_files() {
        let ttf = [0x00, 0x01, 0x00, 0x00, 0x00];
        assert_eq!(validate_font_file("Thuluth.ttf", &ttf).unwrap(), "Thuluth.ttf");
        assert_eq!(validate_font_file("ديواني.OTF", b"OTTO\0").unwrap(), "ديواني.OTF");
        assert!(validate_font_file("mac.ttf", b"true").is_ok());

        // not a font name, wrong extension, wrong signature, path tricks
        for (name, data) in [
            ("font.woff2", &ttf[..]),
            ("font.exe", &ttf[..]),
            ("font.ttf", &b"MZ\x90\0"[..]),
            ("font.ttf", &b"<svg"[..]),
            ("font.ttf", &b""[..]),
            ("../font.ttf", &ttf[..]),
            ("fonts/font.ttf", &ttf[..]),
            ("C:font.ttf", &ttf[..]),
            ("CON.ttf", &ttf[..]),
        ] {
            assert!(validate_font_file(name, data).is_err(), "accepted {name:?}");
        }
        let mut big = vec![0u8; MAX_FONT_BYTES + 1];
        big[1] = 0x01; // a valid signature, so only the size can reject it
        assert!(validate_font_file("big.ttf", &big).is_err());
    }

    #[test]
    fn rejects_windows_reserved_file_names() {
        for bad in ["CON", "con.png", "COM1.txt", "LPT9.log"] {
            assert!(validate_file_name(bad).is_err(), "accepted {bad:?}");
        }
        for ok in ["COM0.txt", "CONSOLE.txt", "LPT0.log"] {
            assert!(validate_file_name(ok).is_ok(), "rejected {ok:?}");
        }
    }

    #[test]
    fn normalizes_only_supported_export_formats() {
        for (input, expected) in [
            ("docx", "docx"),
            ("DOCX", "docx"),
            ("odt", "odt"),
            ("epub", "epub"),
            ("html", "html"),
        ] {
            assert_eq!(normalize_export_format(input).unwrap(), expected);
        }
        for bad in ["pdf", "", "docx ", " docx", "../docx", "docx\0"] {
            assert!(normalize_export_format(bad).is_err(), "accepted {bad:?}");
        }
    }

    #[test]
    fn pandoc_candidates_cover_both_platform_names() {
        let names = pandoc_binary_names();
        assert!(names.contains(&"pandoc"), "missing pandoc: {names:?}");
        assert!(names.contains(&"pandoc.exe"), "missing pandoc.exe: {names:?}");
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("sw-pandoc-{}-{}", std::process::id(), name));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn docx_export_runs_pandoc_when_available() {
        if std::process::Command::new("pandoc")
            .arg("--version")
            .output()
            .is_err()
        {
            return; // optional external tool
        }
        let dir = temp_dir("docx");
        let in_path = dir.join(".temp_export.md");
        let out_path = dir.join(".temp_export.docx");
        let reference = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/reference.docx");
        let args = vec![
            "-f".to_string(),
            "markdown+latex_macros+tex_math_dollars".to_string(),
            "-M".to_string(),
            "lang=ar".to_string(),
            "-M".to_string(),
            "dir=rtl".to_string(),
            "--reference-doc".to_string(),
            reference.to_string_lossy().to_string(),
        ];
        let markdown = "---\ntitle: Test\ndir: rtl\nlang: ar\n---\n\n# عنوان\n\nمرحبا $x^2$\n";
        let bytes = export_pandoc_blocking(
            "pandoc".to_string(),
            dir.clone(),
            in_path.clone(),
            out_path.clone(),
            markdown.to_string(),
            args,
        )
        .expect("pandoc docx export");
        assert!(bytes.starts_with(b"PK"), "not a zip/docx");
        assert!(!in_path.exists() && !out_path.exists(), "temp files not cleaned");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_pandoc_reports_a_clear_error() {
        let dir = temp_dir("missing-pandoc");
        let in_path = dir.join(".temp_export.md");
        let out_path = dir.join(".temp_export.docx");
        let err = export_pandoc_blocking(
            "definitely-not-pandoc-xyz".to_string(),
            dir.clone(),
            in_path,
            out_path,
            "text".to_string(),
            vec![],
        )
        .unwrap_err();
        assert!(err.contains("Pandoc"), "error was: {err}");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn spellcheck_strips_tashkeel_dagger_alif_and_tatweel() {
        assert_eq!(strip_arabic_marks("كَتَبَ"), "كتب");
        assert_eq!(strip_arabic_marks("اللّٰه"), "الله");
        assert_eq!(strip_arabic_marks("كـــتاب"), "كتاب");
        assert_eq!(strip_arabic_marks("الْحَمْدُ"), "الحمد");
    }

    #[test]
    fn spellcheck_tokenizes_on_word_boundaries_with_utf16_offsets() {
        let text = "كَتَبَ الطالبُ الدرسَ";
        let tokens = tokenize_arabic_words(text);
        assert_eq!(
            tokens.iter().map(|t| t.normalized.as_str()).collect::<Vec<_>>(),
            ["كتب", "الطالب", "الدرس"]
        );
        assert_eq!((tokens[0].start, tokens[0].end), (0, 6));
        assert_eq!((tokens[1].start, tokens[1].end), (7, 14));
        assert_eq!((tokens[2].start, tokens[2].end), (15, 21));
        assert_eq!(tokens[0].word, "كَتَبَ");
    }

    #[test]
    fn spellcheck_skips_non_arabic_single_letters_and_digits() {
        assert!(tokenize_arabic_words("Hello 123").is_empty());
        assert!(tokenize_arabic_words("و ب").is_empty());
        assert!(tokenize_arabic_words("١٥").is_empty());
        let mixed = tokenize_arabic_words("Hello كَتَبَ 123");
        assert_eq!(mixed.len(), 1);
        assert_eq!((mixed[0].start, mixed[0].end), (6, 12));
    }

    #[test]
    fn spellcheck_quranic_text_has_no_false_fragments() {
        let text = "الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ";
        let tokens = tokenize_arabic_words(text);
        assert_eq!(
            tokens.iter().map(|t| t.normalized.as_str()).collect::<Vec<_>>(),
            ["الحمد", "لله", "رب", "العالمين"]
        );
    }

    #[test]
    fn dictionary_normalization_matches_the_search_forms() {
        assert_eq!(normalize_arabic("الْكِتَابُ"), "الكتاب");
        assert_eq!(normalize_arabic("إسلام"), "اسلام");
        assert_eq!(normalize_arabic("مدرسة"), "مدرسه");
        assert_eq!(normalize_arabic("كــتاب"), "كتاب");
        assert_eq!(normalize_arabic("  كلمة   أخرى "), "كلمه اخري");
    }

    #[test]
    fn dictionary_fts_search_and_like_fallback() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE lisanularab (id INTEGER PRIMARY KEY, word TEXT, meanings TEXT, word_norm TEXT, root_norm TEXT);
            INSERT INTO lisanularab VALUES
              (1, 'مدرسة', 'school', 'مدرسه', NULL),
              (2, 'كتاب', 'book', 'كتاب', NULL);
            CREATE VIRTUAL TABLE lisanularab_fts USING fts5(word_norm, root_norm, content='lisanularab', content_rowid='id');
            INSERT INTO lisanularab_fts(lisanularab_fts) VALUES('rebuild');

            CREATE TABLE mujamul_wasith (id INTEGER PRIMARY KEY, word TEXT, meanings TEXT);
            INSERT INTO mujamul_wasith VALUES (1, 'كتاب', 'book');
            "#,
        )
        .unwrap();

        let fts = search_dict(&conn, "مدرسة", "lisanularab", false).unwrap();
        assert_eq!(fts.len(), 1);
        assert_eq!(fts[0].word, "مدرسة");
        assert_eq!(fts[0].dict_ar, "لسان العرب");

        // Normalization means a bare spelling finds the vocalized headword.
        let normalized = search_dict(&conn, "مدرسه", "lisanularab", false).unwrap();
        assert_eq!(normalized.len(), 1);

        // No FTS table → the LIKE fallback keeps older databases working.
        let fallback = search_dict(&conn, "كتاب", "mujamul_wasith", false).unwrap();
        assert_eq!(fallback.len(), 1);
        assert_eq!(fallback[0].meanings, "book");
    }

    #[test]
    fn hadith_match_query_normalizes_and_prefixes_each_token() {
        assert_eq!(
            hadith_match_query("الْأَعْمَالُ"),
            Some("\"الاعمال\"*".to_string())
        );
        assert_eq!(
            hadith_match_query("الصلاة   النية"),
            Some("\"الصلاه\"* AND \"النيه\"*".to_string())
        );
        assert_eq!(hadith_match_query("a"), None);
        assert_eq!(hadith_match_query("   "), None);
    }

    fn hadith_test_connection() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE books (key TEXT PRIMARY KEY, title_ar TEXT);
            CREATE TABLE hadiths (
              id INTEGER PRIMARY KEY,
              id_in_book INTEGER,
              book_key TEXT,
              chapter_ar TEXT,
              chapter_en TEXT,
              arabic TEXT,
              english TEXT,
              arabic_norm TEXT,
              chapter_norm TEXT
            );
            CREATE VIRTUAL TABLE hadiths_fts USING fts5(
              arabic_norm, chapter_norm, english,
              content='hadiths', content_rowid='id'
            );
            INSERT INTO books VALUES ('bukhari', 'صحيح البخاري');
            INSERT INTO hadiths VALUES
              (1, 1, 'bukhari', 'بدء الوحي', 'Revelation',
               'إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ',
               'Actions are but by intentions',
               'انما الاعمال بالنيات', 'بدء الوحي'),
              (2, 2, 'bukhari', 'كتاب الإيمان', 'Faith',
               'بُنِيَ الْإِسْلَامُ عَلَى خَمْسٍ',
               'Islam is based on five pillars',
               'بني الاسلام علي خمس', 'كتاب الايمان');
            INSERT INTO hadiths_fts(hadiths_fts) VALUES('rebuild');
            "#,
        )
        .unwrap();
        conn
    }

    #[test]
    fn hadith_fts_search_matches_arabic_chapter_and_english() {
        let conn = hadith_test_connection();

        // Vocalized query finds the diacritic-free indexed text.
        let arabic = search_hadith_conn(&conn, "الأعمال", 10).unwrap();
        assert_eq!(arabic.len(), 1);
        assert_eq!(arabic[0].id_in_book, 1);
        assert_eq!(arabic[0].book_title, "صحيح البخاري");
        assert_eq!(arabic[0].chapter, "بدء الوحي");
        assert_eq!(arabic[0].english, "Actions are but by intentions");

        let chapter = search_hadith_conn(&conn, "الوحي", 10).unwrap();
        assert_eq!(chapter.len(), 1);
        assert_eq!(chapter[0].id_in_book, 1);

        let english = search_hadith_conn(&conn, "pillars", 10).unwrap();
        assert_eq!(english.len(), 1);
        assert_eq!(english[0].id_in_book, 2);

        // Several terms are ANDed rather than treated as one phrase.
        let multi = search_hadith_conn(&conn, "الاسلام خمس", 10).unwrap();
        assert_eq!(multi.len(), 1);
        assert_eq!(multi[0].id_in_book, 2);
    }

    #[test]
    fn hadith_status_reports_rows_and_books() {
        let conn = hadith_test_connection();
        let status = hadith_status_conn(&conn);
        assert!(status.available);
        assert_eq!(status.total, 2);
        assert_eq!(status.books, 1);
    }
}
