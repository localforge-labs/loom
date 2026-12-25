fn main() {
    println!("cargo:rerun-if-changed=BUILD_NUMBER");
    let build_number = std::fs::read_to_string("BUILD_NUMBER")
        .expect("BUILD_NUMBER must be present at the project root");
    let build_number = build_number.trim();
    assert!(
        !build_number.is_empty()
            && build_number
                .chars()
                .all(|character| character.is_ascii_digit()),
        "BUILD_NUMBER must contain a non-negative integer"
    );
    println!("cargo:rustc-env=CREWBOT_BUILD_NUMBER={build_number}");
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new()
                .commands(&["open_external_url", "set_megathread_pet_visible"]),
        ),
    )
    .expect("failed to run tauri-build");
}
