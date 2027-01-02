use std::env;
use std::fs;
use std::path::{Path, PathBuf};

fn collect_files(base: &Path, prefix: &str, out: &mut Vec<(String, PathBuf)>) {
    if !base.exists() {
        return;
    }
    if base.is_file() {
        out.push((prefix.to_string(), base.to_path_buf()));
        return;
    }
    let mut entries: Vec<_> = match fs::read_dir(base) {
        Ok(rd) => rd.filter_map(|e| e.ok()).collect(),
        Err(_) => return,
    };
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let web_path = if prefix == "/" {
            format!("/{}", name)
        } else {
            format!("{}/{}", prefix.trim_end_matches('/'), name)
        };
        if path.is_dir() {
            collect_files(&path, &web_path, out);
        } else if path.is_file() {
            out.push((web_path, path));
        }
    }
}

fn content_type_for(web_path: &str) -> &'static str {
    if web_path.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if web_path.ends_with(".js") || web_path.ends_with(".mjs") {
        "application/javascript; charset=utf-8"
    } else if web_path.ends_with(".json") {
        "application/json; charset=utf-8"
    } else if web_path.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if web_path.ends_with(".svg") {
        "image/svg+xml"
    } else if web_path.ends_with(".png") {
        "image/png"
    } else if web_path.ends_with(".ico") {
        "image/x-icon"
    } else if web_path.ends_with(".woff2") {
        "font/woff2"
    } else {
        "application/octet-stream"
    }
}

fn main() {
    println!("cargo:rerun-if-env-changed=CARGO_FEATURE_GUI_TRAY");

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR not set"));
    let dest = out_dir.join("embedded_shell_assets.rs");

    if env::var("CARGO_FEATURE_GUI_TRAY").is_err() {
        fs::write(
            &dest,
            "#[allow(dead_code)]\npub fn lookup_embedded_shell_asset(_path: &str) -> Option<(&'static str, &'static [u8])> { None }\n",
        )
        .expect("failed to write empty embedded_shell_assets.rs");
        return;
    }

    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let host_ui_dir = manifest_dir.join("host-ui");
    let shell_root = manifest_dir.join("../shell");

    let mut files: Vec<(String, PathBuf)> = Vec::new();
    collect_files(&host_ui_dir, "/", &mut files);
    collect_files(&shell_root.join("_components"), "/_components", &mut files);
    collect_files(&shell_root.join("_assets"), "/_assets", &mut files);
    let err_page = shell_root.join("_pages/error.html");
    if err_page.is_file() {
        files.push(("/_pages/error.html".to_string(), err_page));
    }

    // Deduplicate by web_path (android_assets takes precedence if duplicated)
    let mut seen = std::collections::BTreeSet::new();
    let mut unique: Vec<(String, PathBuf)> = Vec::new();
    for (web_path, fs_path) in files {
        if seen.insert(web_path.clone()) {
            println!("cargo:rerun-if-changed={}", fs_path.display());
            unique.push((web_path, fs_path));
        }
    }

    let mut code = String::from(
        "#[allow(dead_code)]\npub fn lookup_embedded_shell_asset(path: &str) -> Option<(&'static str, &'static [u8])> {\n    match path {\n",
    );
    for (web_path, fs_path) in &unique {
        let abs = fs::canonicalize(fs_path).unwrap_or_else(|_| fs_path.clone());
        // Strip Windows \\?\ extended-length prefix so rustc include_bytes! works cleanly everywhere
        let abs_str = abs.to_string_lossy().to_string();
        let clean_path = abs_str.strip_prefix(r"\\?\").unwrap_or(&abs_str);
        let escaped = clean_path.replace('\\', "/");
        let mime = content_type_for(web_path);
        code.push_str(&format!(
            "        {:?} => Some(({:?}, include_bytes!({:?}))),\n",
            web_path, mime, escaped
        ));
    }
    code.push_str("        _ => None,\n    }\n}\n");

    fs::write(&dest, code).expect("failed to write embedded_shell_assets.rs");
}
