// Ukrywa konsolę w wersji release na Windows
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    korki_studio_lib::run()
}
