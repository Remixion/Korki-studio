mod ctm;
mod sim;
mod storage;

use sim::{FdPoint, SimConfig, Simulation, Snapshot};
use std::sync::Mutex;
use tauri::{Manager, State};

struct AppState {
    sim: Mutex<Simulation>,
}

#[tauri::command]
fn sim_reset(state: State<AppState>, cfg: SimConfig) -> Snapshot {
    let mut s = state.sim.lock().unwrap();
    *s = Simulation::new(cfg);
    s.snapshot()
}

#[tauri::command]
fn sim_step(state: State<AppState>, steps: u32, dt: f64) -> Snapshot {
    let mut s = state.sim.lock().unwrap();
    s.step_n(steps.min(10_000), dt);
    s.snapshot()
}

#[tauri::command]
async fn sim_fundamental(
    cfg: SimConfig,
    n_min: usize,
    n_max: usize,
    n_step: usize,
    warmup_s: f64,
    measure_s: f64,
) -> Vec<FdPoint> {
    // obliczenia w osobnym wątku, żeby nie blokować interfejsu
    tauri::async_runtime::spawn_blocking(move || {
        sim::fundamental_diagram(&cfg, n_min, n_max, n_step, warmup_s, measure_s)
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
async fn ctm_run(cfg: ctm::CtmConfig) -> Result<ctm::CtmResult, String> {
    tauri::async_runtime::spawn_blocking(move || ctm::run(&cfg))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn workspace_dir() -> Result<String, String> {
    storage::workspace_dir().map(|p| p.display().to_string())
}

#[tauri::command]
fn save_project(name: String, data: String) -> Result<String, String> {
    storage::save_project(&name, &data)
}

#[tauri::command]
fn load_project(name: String) -> Result<Option<String>, String> {
    storage::load_project(&name)
}

#[tauri::command]
fn list_projects() -> Result<Vec<String>, String> {
    storage::list_projects()
}

#[tauri::command]
fn export_file(filename: String, contents: String) -> Result<String, String> {
    storage::export_file(&filename, &contents)
}

#[tauri::command]
fn export_file_b64(filename: String, b64: String) -> Result<String, String> {
    storage::export_file_b64(&filename, &b64)
}

#[tauri::command]
fn sumo_version() -> Option<String> {
    storage::sumo_version()
}

#[tauri::command]
fn run_sumo(config_path: String, gui: bool) -> Result<String, String> {
    storage::run_sumo(&config_path, gui)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            storage::init(app.path().app_data_dir().ok());
            Ok(())
        })
        .manage(AppState { sim: Mutex::new(Simulation::new(SimConfig::default())) })
        .invoke_handler(tauri::generate_handler![
            sim_reset,
            sim_step,
            sim_fundamental,
            ctm_run,
            workspace_dir,
            save_project,
            load_project,
            list_projects,
            export_file,
            export_file_b64,
            sumo_version,
            run_sumo
        ])
        .run(tauri::generate_context!())
        .expect("błąd podczas uruchamiania aplikacji");
}
