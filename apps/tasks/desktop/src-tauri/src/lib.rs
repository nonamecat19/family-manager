use tauri::{Manager, WebviewWindow};
use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut, ShortcutState};

const NEW_TASK_SCRIPT: &str = r#"window.dispatchEvent(new KeyboardEvent("keydown", { key: "n", bubbles: true, cancelable: true }));"#;

fn new_task_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_shortcut(new_task_shortcut())
                .expect("Ctrl+Alt+Space is built from typed parts; it cannot fail to parse")
                .with_handler(|app, _shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if let Some(window) = app.get_webview_window("main") {
                        open_new_task(&window);
                    }
                })
                .build(),
        )
        .run(tauri::generate_context!())
        .expect("failed to start the Family Tasks window");
}

fn open_new_task(window: &WebviewWindow) {
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
    let _ = window.eval(NEW_TASK_SCRIPT);
}
