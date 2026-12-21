fn main() {
    println!("cargo:rerun-if-changed=tauri.macos.conf.json");
    tauri_build::build()
}
