use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct AppConfig {
    pub hotkey_text: String,
    pub overlay_width: u32,
    pub overlay_max_height: u32,
    /// Idle unload timeout in seconds: 0 = disabled, 30 (default), 120, 300
    pub idle_unload_secs: u64,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            hotkey_text: "Alt+Q".to_string(),
            overlay_width: 720,
            overlay_max_height: 600,
            idle_unload_secs: 30,
        }
    }
}

pub fn app_data_dir() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("wdskOverlay")
}

pub fn config_file_path() -> PathBuf {
    app_data_dir().join("config.json")
}

pub fn gemini_profile_dir() -> PathBuf {
    app_data_dir().join("gemini_profile")
}

pub fn load_or_create_config() -> AppConfig {
    let path = config_file_path();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(mut cfg) = serde_json::from_str::<AppConfig>(&raw) {
            if cfg.hotkey_text.trim().is_empty() {
                cfg.hotkey_text = "Alt+Q".to_string();
            }
            if cfg.overlay_max_height == 0 || cfg.overlay_max_height > 600 {
                cfg.overlay_max_height = 600;
            }
            if cfg.idle_unload_secs != 0 && cfg.idle_unload_secs < 10 {
                cfg.idle_unload_secs = 30;
            }
            return cfg;
        }
    }

    let cfg = AppConfig::default();
    let _ = save_config(&cfg);
    cfg
}

pub fn save_config(cfg: &AppConfig) -> Result<(), String> {
    let path = config_file_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create config dir: {e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    let data =
        serde_json::to_string_pretty(cfg).map_err(|e| format!("Failed to serialize config: {e}"))?;
    fs::write(&tmp, data).map_err(|e| format!("Failed to write temp config: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Failed to commit config: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_roundtrip_serde() {
        let cfg = AppConfig::default();
        let json = serde_json::to_string(&cfg).expect("serialize");
        let parsed: AppConfig = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(cfg, parsed);
    }

    #[test]
    fn migrates_legacy_config_with_extra_fields() {
        let legacy = r#"{"ws_port":17890,"hotkey_text":"Alt+W","hotkey_screenshot":"Alt+S"}"#;
        let parsed: AppConfig = serde_json::from_str(legacy).expect("parse legacy");
        assert_eq!(parsed.hotkey_text, "Alt+W");
        assert_eq!(parsed.overlay_max_height, 600);
        assert_eq!(parsed.idle_unload_secs, 30);
    }

    #[test]
    fn idle_unload_secs_roundtrip() {
        for secs in [0u64, 30, 120, 300] {
            let cfg = AppConfig {
                idle_unload_secs: secs,
                ..AppConfig::default()
            };
            let json = serde_json::to_string(&cfg).expect("serialize");
            let parsed: AppConfig = serde_json::from_str(&json).expect("deserialize");
            assert_eq!(parsed.idle_unload_secs, secs);
        }
    }
}
