use axum::{extract::State, response::IntoResponse, Json};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    process::Command,
    sync::{Mutex, OnceLock},
    time::Duration,
};

const RELEASE_API: &str = "https://api.github.com/repos/localforge-labs/CrewBot/releases/latest";
const RELEASE_BASE: &str = "https://github.com/localforge-labs/CrewBot/releases/download";
const MAX_ARCHIVE_BYTES: usize = 100 * 1024 * 1024;

#[derive(Clone, Debug, Serialize)]
pub struct UpdateStatus {
    pub phase: String,
    pub current_version: String,
    pub current_build_number: String,
    pub latest_version: Option<String>,
    pub latest_build_number: Option<String>,
    pub release_url: Option<String>,
    pub message: String,
    pub restart_available: bool,
}

impl Default for UpdateStatus {
    fn default() -> Self {
        Self {
            phase: "idle".into(),
            current_version: env!("CARGO_PKG_VERSION").into(),
            current_build_number: env!("CREWBOT_BUILD_NUMBER").into(),
            latest_version: None,
            latest_build_number: None,
            release_url: None,
            message: "Update check has not run yet.".into(),
            restart_available: false,
        }
    }
}

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<ReleaseAsset>,
}

#[derive(Deserialize)]
struct ReleaseAsset {
    name: String,
    browser_download_url: String,
    size: u64,
    digest: Option<String>,
}

#[derive(Clone)]
struct LinuxReleaseAsset {
    version: String,
    build_number: String,
    name: String,
    download_url: String,
    digest: String,
    size: u64,
    release_url: String,
}

static STATUS: OnceLock<Mutex<UpdateStatus>> = OnceLock::new();

fn status_lock() -> &'static Mutex<UpdateStatus> {
    STATUS.get_or_init(|| Mutex::new(UpdateStatus::default()))
}

pub fn status() -> UpdateStatus {
    status_lock().lock().unwrap().clone()
}

fn set_status(status: UpdateStatus) {
    *status_lock().lock().unwrap() = status;
}

fn status_with(
    phase: &str,
    message: impl Into<String>,
    release: Option<&LinuxReleaseAsset>,
    restart_available: bool,
) -> UpdateStatus {
    UpdateStatus {
        phase: phase.into(),
        current_version: env!("CARGO_PKG_VERSION").into(),
        current_build_number: env!("CREWBOT_BUILD_NUMBER").into(),
        latest_version: release.map(|value| value.version.clone()),
        latest_build_number: release.map(|value| value.build_number.clone()),
        release_url: release.map(|value| value.release_url.clone()),
        message: message.into(),
        restart_available,
    }
}

pub fn start_background_check_on(handle: &tokio::runtime::Handle) {
    let mut current = status_lock().lock().unwrap();
    if matches!(
        current.phase.as_str(),
        "checking" | "downloading" | "installing" | "ready" | "restarting"
    ) {
        return;
    }
    *current = status_with(
        "checking",
        "Checking for the latest CrewBot release…",
        None,
        false,
    );
    handle.spawn(run_check());
}

pub async fn get_status() -> Json<UpdateStatus> {
    Json(status())
}

pub async fn check_now() -> Json<UpdateStatus> {
    start_background_check_on(&tokio::runtime::Handle::current());
    Json(status())
}

pub async fn restart_now(
    State(state): State<std::sync::Arc<crate::AppState>>,
) -> impl IntoResponse {
    let current = status();
    if current.phase != "ready" || !current.restart_available {
        return (
            axum::http::StatusCode::CONFLICT,
            Json(
                serde_json::json!({"error": "There is no installed update ready to restart into."}),
            ),
        )
            .into_response();
    }

    let runtime = state.gui_runtime.lock().unwrap().clone();
    let Some(runtime) = runtime else {
        return (
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({"error": "CrewBot's desktop window is not ready to restart."})),
        )
            .into_response();
    };

    let mut restarting = current;
    restarting.phase = "restarting".into();
    restarting.message = "Restarting CrewBot with the downloaded update…".into();
    set_status(restarting.clone());
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(900)).await;
        crate::gui::restart(runtime);
    });
    Json(restarting).into_response()
}

async fn run_check() {
    match latest_release_asset().await {
        Ok(release) => {
            let Some(release) = release else {
                set_status(status_with(
                    "up_to_date",
                    "CrewBot is up to date.",
                    None,
                    false,
                ));
                return;
            };

            set_status(status_with(
                "downloading",
                format!("Downloading CrewBot {} in the background…", release.version),
                Some(&release),
                false,
            ));

            match download_and_install(&release).await {
                Ok(installed) => {
                    let message = if installed {
                        format!(
                            "CrewBot {} is installed and ready. Restart CrewBot now or close and reopen it to finish the update.",
                            release.version
                        )
                    } else {
                        format!(
                            "CrewBot {} is downloaded, but this installation location cannot be replaced automatically. Install the release from GitHub.",
                            release.version
                        )
                    };
                    set_status(status_with(
                        if installed { "ready" } else { "available" },
                        message,
                        Some(&release),
                        installed,
                    ));
                }
                Err(error) => set_status(status_with("error", error, Some(&release), false)),
            }
        }
        Err(error) => set_status(status_with("error", error, None, false)),
    }
}

async fn latest_release_asset() -> Result<Option<LinuxReleaseAsset>, String> {
    if !cfg!(target_os = "linux") {
        return Err(
            "Automatic release updates are currently available for Linux archive installs.".into(),
        );
    }
    let client = reqwest::Client::builder()
        .user_agent(format!("CrewBot/{}", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|error| format!("Could not prepare the update check: {error}"))?;
    let release = client
        .get(RELEASE_API)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|error| format!("Could not check for updates: {error}"))?
        .json::<GitHubRelease>()
        .await
        .map_err(|error| format!("The latest release information could not be read: {error}"))?;

    if release.draft || release.prerelease {
        return Err("GitHub did not return a stable CrewBot release.".into());
    }
    let version = release
        .tag_name
        .strip_prefix('v')
        .ok_or_else(|| "The latest release has an invalid version tag.".to_string())?;
    let latest_version = parse_version(version)
        .ok_or_else(|| "The latest release has an invalid version tag.".to_string())?;
    let current_version = parse_version(env!("CARGO_PKG_VERSION"))
        .ok_or_else(|| "CrewBot's current version could not be compared.".to_string())?;
    let current_build = env!("CREWBOT_BUILD_NUMBER")
        .parse::<u64>()
        .map_err(|_| "CrewBot's current build number could not be compared.".to_string())?;
    let arch = match std::env::consts::ARCH {
        "x86_64" => "x86_64",
        "aarch64" => "aarch64",
        _ => {
            return Err(
                "Automatic release updates are not available for this CPU architecture yet.".into(),
            )
        }
    };

    let expected_prefix = format!("crewbot-v{version}-build");
    let expected_suffix = format!("-{arch}-linux.tar.gz");
    let asset = release
        .assets
        .into_iter()
        .filter_map(|asset| {
            let build = asset
                .name
                .strip_prefix(&expected_prefix)?
                .strip_suffix(&expected_suffix)?;
            if build.is_empty() || !build.bytes().all(|byte| byte.is_ascii_digit()) {
                return None;
            }
            let build_number = build.parse::<u64>().ok()?;
            Some((asset, build_number))
        })
        .max_by_key(|(_, build)| *build);

    let Some((asset, latest_build)) = asset else {
        return Err(format!(
            "No Linux {} release archive is published yet.",
            arch
        ));
    };
    if (latest_version, latest_build) <= (current_version, current_build) {
        return Ok(None);
    }
    if asset.size == 0 || asset.size > MAX_ARCHIVE_BYTES as u64 {
        return Err("The published update archive has an invalid or unsupported size.".into());
    }
    let digest = asset
        .digest
        .as_deref()
        .and_then(|value| value.strip_prefix("sha256:"))
        .filter(|value| value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .ok_or_else(|| {
            "GitHub did not provide a valid SHA-256 digest for the update archive.".to_string()
        })?
        .to_ascii_lowercase();
    let expected_name = format!("crewbot-v{version}-build{latest_build}-{arch}-linux.tar.gz");
    if asset.name != expected_name {
        return Err("The latest release archive name did not match its version metadata.".into());
    }
    let expected_url = format!("{RELEASE_BASE}/{}/{expected_name}", release.tag_name);
    if asset.browser_download_url != expected_url {
        return Err(
            "The latest release archive URL did not match the official CrewBot release location."
                .into(),
        );
    }

    Ok(Some(LinuxReleaseAsset {
        version: version.into(),
        build_number: latest_build.to_string(),
        name: expected_name,
        download_url: expected_url,
        digest,
        size: asset.size,
        release_url: format!(
            "https://github.com/localforge-labs/CrewBot/releases/tag/{}",
            release.tag_name
        ),
    }))
}

async fn download_and_install(release: &LinuxReleaseAsset) -> Result<bool, String> {
    let client = reqwest::Client::builder()
        .user_agent(format!("CrewBot/{}", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|error| format!("Could not prepare the update download: {error}"))?;
    let mut response = client
        .get(&release.download_url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|error| format!("Could not download the CrewBot update: {error}"))?;
    if response
        .content_length()
        .is_some_and(|size| size != release.size)
    {
        return Err("The downloaded update size did not match GitHub's release metadata.".into());
    }
    let mut archive = Vec::with_capacity(release.size as usize);
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| format!("The update download did not complete: {error}"))?
    {
        if archive.len().saturating_add(chunk.len()) > release.size as usize
            || archive.len().saturating_add(chunk.len()) > MAX_ARCHIVE_BYTES
        {
            return Err("The downloaded update archive is larger than its published size.".into());
        }
        archive.extend_from_slice(&chunk);
    }
    if archive.len() != release.size as usize || archive.len() > MAX_ARCHIVE_BYTES {
        return Err("The downloaded update archive has an unexpected size.".into());
    }
    let actual_digest = format!("{:x}", Sha256::digest(&archive));
    if actual_digest != release.digest {
        return Err("The downloaded update failed its SHA-256 integrity check.".into());
    }

    let update_dir = crate::db::data_dir().join("updates");
    tokio::fs::create_dir_all(&update_dir)
        .await
        .map_err(|error| format!("Could not create CrewBot's update folder: {error}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tokio::fs::set_permissions(&update_dir, std::fs::Permissions::from_mode(0o700))
            .await
            .map_err(|error| format!("Could not secure CrewBot's update folder: {error}"))?;
    }

    let archive_path = update_dir.join(format!("{}.download", release.name));
    let archive_tmp = update_dir.join(format!(".{}.{}.tmp", release.name, std::process::id()));
    tokio::fs::write(&archive_tmp, &archive)
        .await
        .map_err(|error| format!("Could not stage the downloaded update: {error}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tokio::fs::set_permissions(&archive_tmp, std::fs::Permissions::from_mode(0o600))
            .await
            .map_err(|error| format!("Could not secure the downloaded update: {error}"))?;
    }
    tokio::fs::rename(&archive_tmp, &archive_path)
        .await
        .map_err(|error| format!("Could not finish staging the update: {error}"))?;

    let bundle_name = release.name.trim_end_matches(".tar.gz");
    let info_member = format!("{bundle_name}/release-info");
    let binary_member = format!("{bundle_name}/crewbot");
    let extraction = tokio::task::spawn_blocking(move || {
        let info = tar_member(&archive_path, &info_member)?;
        let binary = tar_member(&archive_path, &binary_member)?;
        Ok::<_, String>((info, binary, archive_path))
    })
    .await
    .map_err(|error| format!("Could not inspect the update archive: {error}"))??;

    let (release_info, binary, archive_path) = extraction;
    let release_info = String::from_utf8(release_info)
        .map_err(|_| "The update's release metadata is not valid text.".to_string())?;
    if !release_info_matches(&release_info, &release.version, &release.build_number) {
        let _ = std::fs::remove_file(&archive_path);
        return Err("The update archive's release metadata did not match the release.".into());
    }
    if binary.is_empty() || binary.len() > MAX_ARCHIVE_BYTES {
        let _ = std::fs::remove_file(&archive_path);
        return Err("The CrewBot update executable has an invalid size.".into());
    }

    let binary_path = crate::db::data_dir().join("updates").join(format!(
        "crewbot-v{}-build{}-{}",
        release.version,
        release.build_number,
        uuid::Uuid::new_v4()
    ));
    tokio::fs::write(&binary_path, &binary)
        .await
        .map_err(|error| format!("Could not stage the CrewBot update executable: {error}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tokio::fs::set_permissions(&binary_path, std::fs::Permissions::from_mode(0o700))
            .await
            .map_err(|error| format!("Could not mark the update executable: {error}"))?;
    }

    let expected_binary_version = format!(
        "CrewBot {} (build {})",
        release.version, release.build_number
    );
    let verify_path = binary_path.clone();
    let version_output = tokio::task::spawn_blocking(move || {
        Command::new(verify_path)
            .arg("--version")
            .output()
            .map_err(|error| format!("Could not verify the update executable: {error}"))
    })
    .await
    .map_err(|error| format!("Could not verify the update executable: {error}"))??;
    let reported_version = String::from_utf8_lossy(&version_output.stdout)
        .trim()
        .to_string();
    if !version_output.status.success() || reported_version != expected_binary_version {
        let _ = std::fs::remove_file(&binary_path);
        let _ = std::fs::remove_file(&archive_path);
        return Err("The downloaded executable did not match the expected CrewBot version.".into());
    }

    set_status(status_with(
        "installing",
        "Verifying the installation and preparing the update…",
        Some(release),
        false,
    ));
    let install_target = auto_install_target();
    if let Some(target) = install_target {
        let binary_hash = format!("{:x}", Sha256::digest(&binary));
        let target_for_blocking = target.clone();
        let binary_for_blocking = binary_path.clone();
        tokio::task::spawn_blocking(move || {
            install_binary_atomically(&binary_for_blocking, &target_for_blocking, &binary_hash)
        })
        .await
        .map_err(|error| format!("Could not install the CrewBot update: {error}"))??;
        let _ = tokio::fs::remove_file(&binary_path).await;
        let _ = tokio::fs::remove_file(&archive_path).await;
        Ok(true)
    } else {
        let _ = tokio::fs::remove_file(&archive_path).await;
        Ok(false)
    }
}

fn parse_version(value: &str) -> Option<(u64, u64, u64)> {
    let mut parts = value.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

fn release_info_matches(value: &str, version: &str, build: &str) -> bool {
    let found_version = value.lines().find_map(|line| line.strip_prefix("version="));
    let found_build = value
        .lines()
        .find_map(|line| line.strip_prefix("build_number="));
    found_version == Some(version) && found_build == Some(build)
}

fn tar_member(archive: &Path, member: &str) -> Result<Vec<u8>, String> {
    let output = Command::new("tar")
        .arg("-xOzf")
        .arg(archive)
        .arg("--")
        .arg(member)
        .output()
        .map_err(|error| format!("Could not inspect CrewBot's update archive: {error}"))?;
    if !output.status.success() {
        return Err("CrewBot's update archive is missing an expected file or is damaged.".into());
    }
    if output.stdout.len() > MAX_ARCHIVE_BYTES {
        return Err("An update file is larger than CrewBot allows.".into());
    }
    Ok(output.stdout)
}

fn auto_install_target() -> Option<PathBuf> {
    #[cfg(target_os = "linux")]
    {
        let home = std::env::var_os("HOME")?;
        let expected = PathBuf::from(home).join(".local/bin/crewbot");
        let current = std::env::current_exe().ok()?;
        if current.file_name()?.to_str()? != "crewbot"
            || !std::fs::symlink_metadata(&expected)
                .ok()?
                .file_type()
                .is_file()
        {
            return None;
        }
        if current.canonicalize().ok()? != expected.canonicalize().ok()? {
            return None;
        }
        Some(expected)
    }
    #[cfg(not(target_os = "linux"))]
    {
        None
    }
}

fn install_binary_atomically(
    source: &Path,
    target: &Path,
    expected_hash: &str,
) -> Result<(), String> {
    #[cfg(unix)]
    use std::os::unix::fs::PermissionsExt;

    let bytes = std::fs::read(source)
        .map_err(|error| format!("Could not read the staged update: {error}"))?;
    let hash = format!("{:x}", Sha256::digest(&bytes));
    if hash != expected_hash {
        return Err("The staged update changed before it could be installed.".into());
    }
    let parent = target
        .parent()
        .ok_or_else(|| "CrewBot's install folder could not be found.".to_string())?;
    let temporary = parent.join(format!(".crewbot-update-{}", uuid::Uuid::new_v4()));
    std::fs::write(&temporary, &bytes)
        .map_err(|error| format!("Could not write the updated CrewBot executable: {error}"))?;
    #[cfg(unix)]
    std::fs::set_permissions(&temporary, std::fs::Permissions::from_mode(0o755)).map_err(
        |error| format!("Could not set permissions on the updated CrewBot executable: {error}"),
    )?;
    std::fs::File::open(&temporary)
        .and_then(|file| file.sync_all())
        .map_err(|error| format!("Could not flush the updated CrewBot executable: {error}"))?;
    if let Err(error) = std::fs::rename(&temporary, target) {
        let _ = std::fs::remove_file(&temporary);
        return Err(format!(
            "Could not replace CrewBot with the downloaded update: {error}"
        ));
    }
    if let Ok(directory) = std::fs::File::open(parent) {
        let _ = directory.sync_all();
    }
    Ok(())
}
