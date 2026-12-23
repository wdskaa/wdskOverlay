#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    wdsk_overlay_lib::run();
}
