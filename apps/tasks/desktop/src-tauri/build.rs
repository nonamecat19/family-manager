fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["session_get", "session_set", "session_clear"]),
    ))
    .expect("failed to build the Family Tasks shell");
}
