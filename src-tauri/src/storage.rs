//! Zapis projektu i eksport plików do folderu roboczego
//! (domyślnie: ~/Dokumenty/PracaInzynierska) oraz integracja z SUMO.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use std::sync::OnceLock;

static APP_DATA: OnceLock<Option<PathBuf>> = OnceLock::new();

/// Wywoływane przy starcie: katalog danych aplikacji (zapas, gdy brak folderu Dokumenty).
pub fn init(app_data: Option<PathBuf>) {
    let _ = APP_DATA.set(app_data);
}

fn candidates() -> Vec<PathBuf> {
    let mut v = Vec::new();
    #[cfg(target_os = "android")]
    {
        // foldery publiczne, widoczne w menedżerze plików telefonu
        v.push(PathBuf::from("/storage/emulated/0/Documents"));
        v.push(PathBuf::from("/storage/emulated/0/Download"));
    }
    #[cfg(not(target_os = "android"))]
    {
        if let Some(d) = dirs::document_dir().or_else(dirs::home_dir) {
            v.push(d);
        }
    }
    if let Some(Some(d)) = APP_DATA.get() {
        v.push(d.clone());
    }
    v
}

pub fn workspace_dir() -> Result<PathBuf, String> {
    let mut last_err = String::from("Nie znaleziono folderu dokumentów");
    for base in candidates() {
        let dir = base.join("PracaInzynierska");
        let ok = fs::create_dir_all(dir.join("projekty"))
            .and_then(|_| fs::create_dir_all(dir.join("eksport")))
            .and_then(|_| fs::write(dir.join("zapis-test.txt"), b"ok"));
        match ok {
            Ok(_) => return Ok(dir),
            Err(e) => last_err = format!("{}: {e}", dir.display()),
        }
    }
    Err(last_err)
}

/// Dopuszcza tylko bezpieczne nazwy plików (bez ścieżek).
fn safe_name(name: &str) -> Result<String, String> {
    let n: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || "-_. ".contains(c) { c } else { '_' })
        .collect();
    let n = n.trim().trim_start_matches('.').to_string();
    if n.is_empty() {
        return Err("Pusta nazwa pliku".into());
    }
    Ok(n)
}

pub fn save_project(name: &str, data: &str) -> Result<String, String> {
    let dir = workspace_dir()?.join("projekty");
    let file = dir.join(format!("{}.json", safe_name(name)?));
    // kopia zapasowa poprzedniej wersji
    if file.exists() {
        let _ = fs::copy(&file, file.with_extension("json.bak"));
    }
    fs::write(&file, data).map_err(|e| e.to_string())?;
    Ok(file.display().to_string())
}

pub fn load_project(name: &str) -> Result<Option<String>, String> {
    let file = workspace_dir()?.join("projekty").join(format!("{}.json", safe_name(name)?));
    if !file.exists() {
        return Ok(None);
    }
    fs::read_to_string(file).map(Some).map_err(|e| e.to_string())
}

pub fn list_projects() -> Result<Vec<String>, String> {
    let dir = workspace_dir()?.join("projekty");
    let mut out: Vec<String> = fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let p = e.path();
            if p.extension()? != "json" {
                return None;
            }
            Some(p.file_stem()?.to_string_lossy().to_string())
        })
        .collect();
    out.sort();
    Ok(out)
}

pub fn export_file(filename: &str, contents: &str) -> Result<String, String> {
    let file = workspace_dir()?.join("eksport").join(safe_name(filename)?);
    fs::write(&file, contents).map_err(|e| e.to_string())?;
    Ok(file.display().to_string())
}

pub fn export_file_b64(filename: &str, b64: &str) -> Result<String, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("Błędne dane: {e}"))?;
    let file = workspace_dir()?.join("eksport").join(safe_name(filename)?);
    fs::write(&file, bytes).map_err(|e| e.to_string())?;
    Ok(file.display().to_string())
}

pub fn sumo_version() -> Option<String> {
    let out = Command::new("sumo").arg("--version").output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines().next().map(|s| s.to_string())
}

pub fn run_sumo(config_path: &str, gui: bool) -> Result<String, String> {
    let p = Path::new(config_path);
    if !p.is_file() {
        return Err(format!("Nie znaleziono pliku: {config_path}"));
    }
    let bin = if gui { "sumo-gui" } else { "sumo" };
    if gui {
        Command::new(bin)
            .arg("-c")
            .arg(p)
            .spawn()
            .map_err(|e| format!("Nie udało się uruchomić {bin}: {e}"))?;
        return Ok(format!("Uruchomiono {bin}"));
    }
    let out = Command::new(bin)
        .arg("-c")
        .arg(p)
        .output()
        .map_err(|e| format!("Nie udało się uruchomić {bin}: {e}"))?;
    let mut s = String::from_utf8_lossy(&out.stdout).to_string();
    s.push_str(&String::from_utf8_lossy(&out.stderr));
    Ok(s)
}
