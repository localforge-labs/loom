//! Local, opt-in screen capture sessions shared with explicitly selected Agents.
//!
//! Frames stay in memory. The capture worker keeps the latest captured JPEG,
//! reusing it when a new sample contains identical pixels, plus a small,
//! temporary set of frames actually sent to a model for input validation. The
//! session stops when the user stops it, Loom exits, or the safety timeout
//! expires. A separately granted desktop-control lease is revoked on stop.

#[cfg(target_os = "linux")]
mod wayland;
use base64::Engine;
use enigo::{Axis, Button, Coordinate, Direction, Enigo, Key, Keyboard, Mouse, Settings};
use image::{codecs::jpeg::JpegEncoder, imageops, DynamicImage, RgbImage, RgbaImage};
#[cfg(target_os = "linux")]
use pipewire::{
    channel,
    context::ContextRc,
    keys::{MEDIA_CATEGORY, MEDIA_ROLE, MEDIA_TYPE},
    main_loop::MainLoopRc,
    properties,
    spa::{
        buffer::meta::MetaCursor,
        param::{
            format::{FormatProperties, MediaSubtype, MediaType},
            format_utils,
            video::{VideoFormat, VideoInfoRaw},
            ParamType,
        },
        pod::{self, serialize::PodSerializer, Pod, Property},
        sys::{SPA_META_Cursor, SPA_PARAM_META_size, SPA_PARAM_META_type},
        utils::{Direction as PipeWireDirection, Fraction, Rectangle, SpaTypes},
    },
    stream::{StreamFlags, StreamRc},
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, VecDeque},
    panic::AssertUnwindSafe,
    sync::{mpsc, Arc, Mutex},
    thread::{self, JoinHandle},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
#[cfg(target_os = "linux")]
use std::{fmt::Display, future::Future};
#[cfg(target_os = "linux")]
use wayland::PortalInput;
#[cfg(target_os = "linux")]
use xcap::Frame;
use xcap::{FrameReceiver, Monitor, Window};
#[cfg(any(target_os = "macos", target_os = "windows"))]
use xcap::{VideoRecorder, VideoRecorderOptions};

const CAPTURE_FPS: u32 = 2;
const MAX_SESSION_AGE: Duration = Duration::from_secs(15 * 60);
const MIN_FRAME_INTERVAL: Duration = Duration::from_millis(450);
const MAX_JPEG_BYTES: usize = 1_500_000;
const MAX_OBSERVED_FRAMES: usize = 8;
const MAX_OBSERVATION_AGE: Duration = Duration::from_secs(90);
const SCREEN_REFRESH_REQUIRED: &str = "Desktop input was not dispatched; refresh the screen";
const POINTER_MOVE_PAUSE_DISTANCE: u32 = 18;

pub(crate) fn needs_screen_refresh(error: &str) -> bool {
    error.starts_with(SCREEN_REFRESH_REQUIRED)
}

#[derive(Clone)]
enum CaptureTarget {
    Display(Monitor),
    Window(Window),
    #[cfg(target_os = "linux")]
    Portal,
}

impl CaptureTarget {
    fn capture_image(&self) -> Result<RgbaImage, String> {
        match self {
            Self::Display(monitor) => monitor.capture_image(),
            Self::Window(window) => window.capture_image(),
            #[cfg(target_os = "linux")]
            Self::Portal => Err(xcap::XCapError::new(
                "Wayland capture is provided by the system portal.",
            )),
        }
        .map_err(|error| format!("Could not capture the selected screen source: {error}"))
    }

    fn control_geometry(&self) -> Option<ControlGeometry> {
        match self {
            Self::Display(monitor) => Some(ControlGeometry {
                x: monitor.x().ok()?,
                y: monitor.y().ok()?,
                width: monitor.width().ok()?,
                height: monitor.height().ok()?,
            }),
            Self::Window(window) => Some(ControlGeometry {
                x: window.x().ok()?,
                y: window.y().ok()?,
                width: window.width().ok()?,
                height: window.height().ok()?,
            }),
            #[cfg(target_os = "linux")]
            Self::Portal => None,
        }
    }
}

struct ActiveVideoCapture {
    frames: FrameReceiver,
    stream: VideoCaptureStream,
    control_geometry: Option<ControlGeometry>,
    capture_bounds: Option<CaptureBounds>,
    cleanup_error: Arc<Mutex<Option<String>>>,
    #[cfg(target_os = "linux")]
    portal_input: Option<PortalInput>,
    #[cfg(target_os = "linux")]
    portal_cursor_position: Option<Arc<Mutex<Option<(i32, i32)>>>>,
}

enum VideoCaptureStream {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    Native(VideoRecorder),
    #[cfg(target_os = "linux")]
    Portal {
        stop: channel::Sender<()>,
        worker: Option<JoinHandle<()>>,
        close_session: Option<Box<dyn FnOnce() -> Result<(), String> + Send>>,
    },
}

impl Drop for ActiveVideoCapture {
    fn drop(&mut self) {
        let mut cleanup_error = None;
        match &mut self.stream {
            #[cfg(any(target_os = "macos", target_os = "windows"))]
            VideoCaptureStream::Native(recorder) => {
                if let Err(error) = recorder.stop() {
                    cleanup_error =
                        Some(format!("Could not stop the native screen stream: {error}"));
                }
            }
            #[cfg(target_os = "linux")]
            VideoCaptureStream::Portal {
                stop,
                worker,
                close_session,
            } => {
                let _ = stop.send(());
                if let Some(close_session) = close_session.take() {
                    if let Err(error) = close_session() {
                        cleanup_error = Some(format!(
                            "Could not close the desktop screen session: {error}"
                        ));
                    }
                }
                if let Some(worker) = worker.take() {
                    if worker.join().is_err() && cleanup_error.is_none() {
                        cleanup_error =
                            Some("The PipeWire screen worker did not shut down cleanly.".into());
                    }
                }
            }
        }
        if let Some(error) = cleanup_error {
            *self.cleanup_error.lock().unwrap() = Some(error);
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ScreenCaptureTarget {
    pub id: String,
    pub title: String,
    pub kind: &'static str,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScreenSessionStatus {
    pub id: String,
    pub conversation_id: Option<String>,
    pub agent_ids: Vec<String>,
    pub state: String,
    pub frame_sequence: u64,
    pub last_frame_at_ms: Option<u64>,
    pub error: Option<String>,
    pub started_at_ms: u64,
    pub desktop_control_enabled: bool,
    pub capture_bounds: Option<CaptureBounds>,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct CaptureBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

impl From<ControlGeometry> for CaptureBounds {
    fn from(value: ControlGeometry) -> Self {
        Self {
            x: value.x,
            y: value.y,
            width: value.width,
            height: value.height,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ScreenFrame {
    pub sequence: u64,
    pub captured_at_ms: u64,
    pub width: u32,
    pub height: u32,
    pub data_url: String,
    #[serde(skip)]
    pub(crate) pixels: Arc<RgbImage>,
}

struct ObservedFrame {
    frame: ScreenFrame,
    observed_at: Instant,
}

struct SessionEntry {
    status: Arc<Mutex<ScreenSessionStatus>>,
    latest: Arc<Mutex<Option<ScreenFrame>>>,
    observed: Arc<Mutex<VecDeque<ObservedFrame>>>,
    stop: mpsc::Sender<()>,
    control: mpsc::Sender<ControlRequest>,
    worker: Option<JoinHandle<()>>,
}

#[derive(Debug, Clone, serde::Deserialize, Serialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum ScreenControlAction {
    Click {
        x: u32,
        y: u32,
        #[serde(default)]
        button: String,
        #[serde(default = "single_click")]
        count: u8,
    },
    Move {
        x: u32,
        y: u32,
    },
    Drag {
        x: u32,
        y: u32,
        to_x: u32,
        to_y: u32,
    },
    Type {
        text: String,
    },
    Key {
        key: String,
        #[serde(default)]
        modifiers: Vec<String>,
    },
    Scroll {
        x: u32,
        y: u32,
        direction: String,
        amount: i32,
    },
}

struct ControlRequest {
    action: ScreenControlAction,
    observed: ScreenFrame,
    expires_at: Instant,
    before_sequence: u64,
    reply: mpsc::SyncSender<Result<ControlDispatch, String>>,
}

struct ControlLease {
    status: Arc<Mutex<ScreenSessionStatus>>,
    observed: Arc<Mutex<VecDeque<ObservedFrame>>>,
}

impl Drop for ControlLease {
    fn drop(&mut self) {
        self.status.lock().unwrap().desktop_control_enabled = false;
        self.observed.lock().unwrap().clear();
    }
}

#[derive(Serialize)]
pub(crate) struct ControlDispatch {
    pub message: String,
    pub before_sequence: u64,
    pub input_dispatched: bool,
}

/// A visual-only cursor cue for Loom's click-through desktop overlay.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentCursorUpdate {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub to_x: Option<i32>,
    pub to_y: Option<i32>,
    pub state: &'static str,
    pub bounds: CaptureBounds,
}

fn single_click() -> u8 {
    1
}

#[derive(Clone, Copy)]
struct ControlGeometry {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(Default)]
pub struct ScreenCaptureManager {
    session: Mutex<Option<SessionEntry>>,
    targets: Mutex<HashMap<String, CaptureTarget>>,
}

impl ScreenCaptureManager {
    pub fn supported(&self) -> bool {
        !self.targets().is_empty()
    }

    pub fn system_picker(&self) -> bool {
        #[cfg(target_os = "linux")]
        {
            is_wayland_session()
        }
        #[cfg(not(target_os = "linux"))]
        {
            false
        }
    }

    pub fn desktop_control_supported(&self) -> bool {
        !crate::server::is_headless()
            && (cfg!(any(target_os = "macos", target_os = "windows"))
                || (cfg!(target_os = "linux") && is_wayland_session()))
    }

    pub fn targets(&self) -> Vec<ScreenCaptureTarget> {
        #[cfg(target_os = "linux")]
        if self.system_picker() {
            let mut cache = self.targets.lock().unwrap();
            cache.clear();
            cache.insert("portal-source".into(), CaptureTarget::Portal);
            return vec![ScreenCaptureTarget {
                id: "portal-source".into(),
                title: "Choose a screen or window".into(),
                kind: "display",
            }];
        }

        let mut captured_targets = Vec::new();
        for monitor in Monitor::all().unwrap_or_default() {
            captured_targets.push(CaptureTarget::Display(monitor));
        }
        // Wayland deliberately uses the compositor's ScreenCast chooser for
        // source selection. XCap's window-only snapshot backend is X11 based.
        if !self.system_picker() {
            for window in Window::all().unwrap_or_default() {
                captured_targets.push(CaptureTarget::Window(window));
            }
        }
        let mut cache = self.targets.lock().unwrap();
        cache.clear();
        captured_targets
            .into_iter()
            .filter_map(|target| {
                let (id, title, kind) = match &target {
                    CaptureTarget::Window(window) => {
                        let id = window.id().ok()?;
                        let title = window.title().unwrap_or_default();
                        let app = window.app_name().unwrap_or_default();
                        let title = if app.is_empty() {
                            title
                        } else if title.is_empty() {
                            app
                        } else {
                            format!("{app} — {title}")
                        };
                        (format!("window-{id}"), title, "window")
                    }
                    CaptureTarget::Display(display) => {
                        let id = display.id().ok()?;
                        let title = display
                            .friendly_name()
                            .or_else(|_| display.name())
                            .unwrap_or_else(|_| format!("Display {id}"));
                        (format!("display-{id}"), title, "display")
                    }
                    #[cfg(target_os = "linux")]
                    CaptureTarget::Portal => unreachable!("Wayland portal target is handled above"),
                };
                cache.insert(id.clone(), target);
                Some(ScreenCaptureTarget { id, title, kind })
            })
            .collect()
    }

    pub fn start(
        &self,
        conversation_id: Option<String>,
        agent_ids: Vec<String>,
        target_id: Option<&str>,
    ) -> Result<ScreenSessionStatus, String> {
        self.start_with_control(conversation_id, agent_ids, target_id, false)
    }

    pub fn start_with_control(
        &self,
        conversation_id: Option<String>,
        mut agent_ids: Vec<String>,
        target_id: Option<&str>,
        desktop_control_enabled: bool,
    ) -> Result<ScreenSessionStatus, String> {
        if !self.supported() {
            return Err("Screen capture is not supported in this Loom environment.".into());
        }
        if desktop_control_enabled && !self.desktop_control_supported() {
            return Err("Desktop control is unavailable on this desktop. Screen sharing can still run in read-only mode.".into());
        }
        if agent_ids.is_empty() || agent_ids.len() > 4 {
            return Err("Choose between one and four Agents for this screen session.".into());
        }
        agent_ids.sort();
        agent_ids.dedup();

        if target_id.is_some() {
            // Re-resolve OS targets immediately before capture so an old UI
            // selection cannot quietly point at a closed or replaced window.
            let _ = self.targets();
        }

        let mut current = self.session.lock().unwrap();
        if let Some(existing) = current.as_mut() {
            let existing_status = existing.status.lock().unwrap();
            if matches!(
                existing_status.state.as_str(),
                "starting" | "active" | "stopping"
            ) {
                return Err(
                    "A screen session is already running. Stop it before starting another.".into(),
                );
            }
            drop(existing_status);
            if let Some(worker) = existing.worker.take() {
                let _ = worker.join();
            }
        }

        let target = target_id
            .map(|id| {
                self.targets
                    .lock()
                    .unwrap()
                    .get(id)
                    .cloned()
                    .ok_or_else(|| "That screen or window is no longer available. Refresh the choices and try again.".to_string())
            })
            .transpose()?
            .or_else(|| {
                #[cfg(target_os = "linux")]
                if self.system_picker() {
                    return Some(CaptureTarget::Portal);
                }
                default_display().map(CaptureTarget::Display)
            });
        if target.is_none() {
            return Err(
                "No capturable screen or window is available in this desktop session.".into(),
            );
        }
        let id = uuid::Uuid::new_v4().to_string();
        let started_at_ms = now_ms();
        let status = Arc::new(Mutex::new(ScreenSessionStatus {
            id: id.clone(),
            conversation_id,
            agent_ids,
            state: "starting".into(),
            frame_sequence: 0,
            last_frame_at_ms: None,
            error: None,
            started_at_ms,
            desktop_control_enabled,
            capture_bounds: None,
        }));
        let latest = Arc::new(Mutex::new(None));
        let worker_status = status.clone();
        let worker_latest = latest.clone();
        let observed = Arc::new(Mutex::new(VecDeque::new()));
        let worker_observed = observed.clone();
        let (stop_tx, stop_rx) = mpsc::channel();
        let (control_tx, control_rx) = mpsc::channel();
        let worker = thread::Builder::new()
            .name("loom-screen-capture".into())
            .spawn(move || {
                capture_worker(
                    worker_status,
                    worker_latest,
                    worker_observed,
                    stop_rx,
                    control_rx,
                    target,
                    desktop_control_enabled,
                )
            })
            .map_err(|error| format!("Could not start screen capture: {error}"))?;
        let new_status = status.lock().unwrap().clone();
        *current = Some(SessionEntry {
            status,
            latest,
            observed,
            stop: stop_tx,
            control: control_tx,
            worker: Some(worker),
        });
        Ok(new_status)
    }

    pub fn desktop_control_allowed(
        &self,
        id: &str,
        conversation_id: &str,
        agent_ids: &[String],
    ) -> bool {
        let session = self.session.lock().unwrap();
        let Some(entry) = session.as_ref() else {
            return false;
        };
        let status = entry.status.lock().unwrap();
        status.id == id
            && status.desktop_control_enabled
            && status.state == "active"
            && validate_agents(&status.agent_ids, agent_ids).is_ok()
            && status.conversation_id.as_deref() == Some(conversation_id)
    }

    #[cfg(test)]
    pub(crate) fn control_action(
        &self,
        id: &str,
        conversation_id: &str,
        agent_ids: &[String],
        frame_sequence: u64,
        action: ScreenControlAction,
    ) -> Result<ControlDispatch, String> {
        self.control_action_with_cursor(
            id,
            conversation_id,
            agent_ids,
            frame_sequence,
            action,
            None,
        )
    }

    pub(crate) fn control_action_with_cursor(
        &self,
        id: &str,
        conversation_id: &str,
        agent_ids: &[String],
        frame_sequence: u64,
        action: ScreenControlAction,
        cursor_sink: Option<Arc<dyn Fn(AgentCursorUpdate) + Send + Sync>>,
    ) -> Result<ControlDispatch, String> {
        let (control, observed, expires_at) = {
            let session = self.session.lock().unwrap();
            let entry = session
                .as_ref()
                .ok_or_else(|| "The screen-control session has ended.".to_string())?;
            let status = entry.status.lock().unwrap();
            if status.id != id || !status.desktop_control_enabled {
                return Err("Desktop control was not granted for this screen session.".into());
            }
            validate_state(&status)?;
            if status.state != "active" {
                return Err("Desktop input permission is not active yet.".into());
            }
            validate_agents(&status.agent_ids, agent_ids)?;
            if status.conversation_id.as_deref() != Some(conversation_id) {
                return Err(
                    "This screen-control session belongs to a different conversation.".into(),
                );
            }
            let frame = entry
                .latest
                .lock()
                .unwrap()
                .clone()
                .ok_or_else(|| "The screen session has no current frame.".to_string())?;
            let observations = entry.observed.lock().unwrap();
            let observation = observations.iter().find(|item| item.frame.sequence == frame_sequence)
                .ok_or_else(|| format!("{SCREEN_REFRESH_REQUIRED}: that frame was not sent to this model request or has expired."))?;
            let expires_at = observation.observed_at + MAX_OBSERVATION_AGE;
            validate_observed_action(&action, &observation.frame, &frame, expires_at)?;
            (entry.control.clone(), observation.frame.clone(), expires_at)
        };

        if let (Some(sink), Some(bounds)) = (cursor_sink, self.capture_bounds(id)) {
            let (point, destination, state) = match &action {
                ScreenControlAction::Click { x, y, .. } => (Some((*x, *y)), None, "click"),
                ScreenControlAction::Move { x, y } => (Some((*x, *y)), None, "move"),
                ScreenControlAction::Drag { x, y, to_x, to_y } => {
                    (Some((*x, *y)), Some((*to_x, *to_y)), "drag")
                }
                ScreenControlAction::Scroll { x, y, .. } => (Some((*x, *y)), None, "scroll"),
                ScreenControlAction::Type { .. } => (None, None, "type"),
                ScreenControlAction::Key { .. } => (None, None, "key"),
            };
            let to_desktop = |x: u32, y: u32| {
                (
                    bounds.x
                        + (x as f64 / observed.width as f64 * bounds.width as f64).round() as i32,
                    bounds.y
                        + (y as f64 / observed.height as f64 * bounds.height as f64).round() as i32,
                )
            };
            let (x, y) = point.map(|(x, y)| to_desktop(x, y)).unzip();
            let (to_x, to_y) = destination.map(|(x, y)| to_desktop(x, y)).unzip();
            sink(AgentCursorUpdate {
                x,
                y,
                to_x,
                to_y,
                state,
                bounds,
            });
        }

        let response_timeout = if matches!(&action, ScreenControlAction::Type { .. }) {
            Duration::from_secs(25)
        } else {
            Duration::from_secs(5)
        };
        let (reply, response) = mpsc::sync_channel(1);
        control
            .send(ControlRequest {
                action,
                observed,
                expires_at: expires_at.min(Instant::now() + response_timeout),
                before_sequence: 0,
                reply,
            })
            .map_err(|_| "The desktop-control worker has stopped.".to_string())?;
        response
            .recv_timeout(response_timeout)
            .map_err(|_| "Desktop control did not respond in time; its effect is unknown. Inspect the screen before doing anything else.".to_string())?
    }

    fn capture_bounds(&self, id: &str) -> Option<CaptureBounds> {
        let session = self.session.lock().ok()?;
        let entry = session.as_ref()?;
        let status = entry.status.lock().ok()?;
        if status.id == id {
            status.capture_bounds
        } else {
            None
        }
    }

    pub fn validate_scope(
        &self,
        id: &str,
        conversation_id: Option<&str>,
        agent_ids: &[String],
    ) -> Result<(), String> {
        let session = self.session.lock().unwrap();
        let entry = session.as_ref().ok_or_else(|| {
            "The screen session has ended. Start it again to share a frame.".to_string()
        })?;
        let status = entry.status.lock().unwrap();
        if status.id != id {
            return Err("That screen session is no longer active.".into());
        }
        validate_state(&status)?;
        validate_agents(&status.agent_ids, agent_ids)?;
        if let (Some(bound), Some(requested)) = (status.conversation_id.as_deref(), conversation_id)
        {
            if bound != requested {
                return Err("This screen session belongs to a different conversation.".into());
            }
        }
        Ok(())
    }

    pub fn latest_for_request(
        &self,
        id: &str,
        conversation_id: &str,
        agent_ids: &[String],
    ) -> Result<ScreenFrame, String> {
        let session = self.session.lock().unwrap();
        let entry = session.as_ref().ok_or_else(|| {
            "The screen session has ended. Start it again to share a frame.".to_string()
        })?;
        let mut status = entry.status.lock().unwrap();
        if status.id != id {
            return Err("That screen session is no longer active.".into());
        }
        validate_state(&status)?;
        validate_agents(&status.agent_ids, agent_ids)?;
        if let Some(bound) = status.conversation_id.as_deref() {
            if bound != conversation_id {
                return Err("This screen session belongs to a different conversation.".into());
            }
        } else {
            status.conversation_id = Some(conversation_id.to_string());
        }
        let frame = entry.latest.lock().unwrap().clone().ok_or_else(|| {
            String::from("Waiting for the first screen frame. Try again in a moment.")
        })?;
        let mut observations = entry.observed.lock().unwrap();
        observations.retain(|item| {
            item.frame.sequence != frame.sequence
                && item.observed_at.elapsed() < MAX_OBSERVATION_AGE
        });
        observations.push_back(ObservedFrame {
            frame: frame.clone(),
            observed_at: Instant::now(),
        });
        while observations.len() > MAX_OBSERVED_FRAMES {
            observations.pop_front();
        }
        Ok(frame)
    }

    pub fn snapshot(&self, id: &str) -> Result<(ScreenSessionStatus, Option<ScreenFrame>), String> {
        let session = self.session.lock().unwrap();
        let entry = session
            .as_ref()
            .ok_or_else(|| "Screen session not found.".to_string())?;
        let status = entry.status.lock().unwrap().clone();
        if status.id != id {
            return Err("Screen session not found.".into());
        }
        let latest = entry.latest.lock().unwrap().clone();
        Ok((status, latest))
    }

    pub fn stop(&self, id: &str) -> Result<ScreenSessionStatus, String> {
        let session = self.session.lock().unwrap();
        let entry = session
            .as_ref()
            .ok_or_else(|| "Screen session not found.".to_string())?;
        let mut status = entry.status.lock().unwrap();
        if status.id != id {
            return Err("Screen session not found.".into());
        }
        if matches!(status.state.as_str(), "starting" | "active" | "stopping") {
            status.state = "stopping".into();
            status.desktop_control_enabled = false;
            let _ = entry.stop.send(());
        }
        *entry.latest.lock().unwrap() = None;
        entry.observed.lock().unwrap().clear();
        Ok(status.clone())
    }
}

impl Drop for ScreenCaptureManager {
    fn drop(&mut self) {
        if let Ok(session) = self.session.get_mut() {
            if let Some(entry) = session.as_mut() {
                let mut status = entry.status.lock().unwrap();
                if matches!(status.state.as_str(), "starting" | "active") {
                    status.state = "stopping".into();
                }
                drop(status);
                let _ = entry.stop.send(());
                if let Some(worker) = entry.worker.take() {
                    let _ = worker.join();
                }
            }
        }
    }
}

fn validate_agents(expected: &[String], requested: &[String]) -> Result<(), String> {
    let mut requested = requested.to_vec();
    requested.sort();
    requested.dedup();
    if expected != requested {
        return Err(
            "This screen session is limited to the Agents selected when it started.".into(),
        );
    }
    Ok(())
}

fn validate_state(status: &ScreenSessionStatus) -> Result<(), String> {
    match status.state.as_str() {
        "starting" | "active" => Ok(()),
        "stopping" => Err("The screen session is stopping.".into()),
        "error" => Err(status
            .error
            .clone()
            .unwrap_or_else(|| "Screen capture failed.".into())),
        _ => Err("The screen session has ended. Start it again to share a frame.".into()),
    }
}

fn validate_control_action(
    action: &ScreenControlAction,
    width: u32,
    height: u32,
) -> Result<(), String> {
    match action {
        ScreenControlAction::Click {
            x,
            y,
            button,
            count,
        } => {
            validate_point(*x, *y, width, height)?;
            if !matches!(button.as_str(), "" | "left" | "right" | "middle") {
                return Err("The click button must be left, right, or middle.".into());
            }
            if !(1..=3).contains(count) {
                return Err("Click count must be 1 to 3.".into());
            }
        }
        ScreenControlAction::Move { x, y } => validate_point(*x, *y, width, height)?,
        ScreenControlAction::Drag { x, y, to_x, to_y } => {
            validate_point(*x, *y, width, height)?;
            validate_point(*to_x, *to_y, width, height)?;
        }
        ScreenControlAction::Type { text } => {
            if text.trim().is_empty() || text.len() > 800 || text.contains('\0') {
                return Err(
                    "Typed text must contain 1 to 800 characters and no null bytes.".into(),
                );
            }
        }
        ScreenControlAction::Key { key, modifiers } => {
            if key_from_name(key).is_none() {
                return Err(
                    "That key is not supported. Use a named key or one Unicode character.".into(),
                );
            }
            if modifiers.len() > 3
                || modifiers
                    .iter()
                    .any(|modifier| !matches!(modifier.as_str(), "shift" | "ctrl" | "alt" | "meta"))
            {
                return Err("Supported key modifiers are shift, ctrl, alt, and meta.".into());
            }
        }
        ScreenControlAction::Scroll {
            x,
            y,
            direction,
            amount,
        } => {
            validate_point(*x, *y, width, height)?;
            if !matches!(direction.as_str(), "up" | "down" | "left" | "right")
                || !(1..=10).contains(amount)
            {
                return Err(
                    "Scroll direction must be up, down, left, or right and amount must be 1 to 10."
                        .into(),
                );
            }
        }
    }
    Ok(())
}

// A spinner, cursor blink, clock, or response animation elsewhere on the
// desktop must not invalidate a stable target. Compare the area the action
// touches; reject changes at that target, changed dimensions, and old frames.
fn validate_observed_action(
    action: &ScreenControlAction,
    observed: &ScreenFrame,
    current: &ScreenFrame,
    expires_at: Instant,
) -> Result<(), String> {
    if Instant::now() >= expires_at {
        return Err(format!(
            "{SCREEN_REFRESH_REQUIRED}: the observation is too old."
        ));
    }
    if (observed.width, observed.height) != (current.width, current.height) {
        return Err(format!(
            "{SCREEN_REFRESH_REQUIRED}: screen dimensions changed."
        ));
    }
    validate_control_action(action, observed.width, observed.height)?;
    if let ScreenControlAction::Drag { to_x, to_y, .. } = action {
        validate_observed_action(
            &ScreenControlAction::Move { x: *to_x, y: *to_y },
            observed,
            current,
            expires_at,
        )?;
    }
    if observed.sequence == current.sequence {
        return Ok(());
    }
    let point = match action {
        ScreenControlAction::Click { x, y, .. }
        | ScreenControlAction::Move { x, y }
        | ScreenControlAction::Drag { x, y, .. }
        | ScreenControlAction::Scroll { x, y, .. } => Some((*x, *y)),
        _ => None,
    };
    let (left, top, right, bottom, step, maximum_changed) = if let Some((x, y)) = point {
        (
            x.saturating_sub(18),
            y.saturating_sub(18),
            (x + 19).min(current.width),
            (y + 19).min(current.height),
            1,
            0.12,
        )
    } else {
        // Keyboard focus cannot be inferred from pixels. Still refuse a major
        // scene change rather than typing into an obviously replaced screen.
        (0, 0, current.width, current.height, 4, 0.20)
    };
    let mut samples = 0;
    let mut changed = 0;
    for y in (top..bottom).step_by(step) {
        for x in (left..right).step_by(step) {
            samples += 1;
            let a = observed.pixels.get_pixel(x, y).0;
            let b = current.pixels.get_pixel(x, y).0;
            let distance: u32 = a.iter().zip(b).map(|(a, b)| a.abs_diff(b) as u32).sum();
            if distance > 90 {
                changed += 1;
            }
        }
    }
    if changed as f64 > samples as f64 * maximum_changed {
        return Err(format!(
            "{SCREEN_REFRESH_REQUIRED}: the target area changed before the action."
        ));
    }
    Ok(())
}

fn validate_point(x: u32, y: u32, width: u32, height: u32) -> Result<(), String> {
    if width == 0 || height == 0 || x >= width || y >= height {
        return Err("The requested point is outside the current screen frame.".into());
    }
    Ok(())
}

fn execute_control_action(
    enigo: &mut Enigo,
    action: &ScreenControlAction,
    geometry: ControlGeometry,
    frame_width: u32,
    frame_height: u32,
) -> Result<String, String> {
    let input_error = |error: enigo::InputError| format!("Desktop input failed: {error}");
    match action {
        ScreenControlAction::Click {
            x,
            y,
            button,
            count,
        } => {
            let frame_x = *x;
            let frame_y = *y;
            let (x, y) =
                frame_point_to_desktop(frame_x, frame_y, geometry, frame_width, frame_height)?;
            enigo
                .move_mouse(x, y, Coordinate::Abs)
                .map_err(input_error)?;
            let button = match button.as_str() {
                "right" => Button::Right,
                "middle" => Button::Middle,
                _ => Button::Left,
            };
            for index in 0..*count {
                if index > 0 {
                    thread::sleep(Duration::from_millis(90));
                }
                enigo
                    .button(button, Direction::Click)
                    .map_err(input_error)?;
            }
            Ok(format!(
                "Dispatched {count} click(s) at frame position ({frame_x}, {frame_y})."
            ))
        }
        ScreenControlAction::Move { x, y } => {
            let (x, y) = frame_point_to_desktop(*x, *y, geometry, frame_width, frame_height)?;
            enigo
                .move_mouse(x, y, Coordinate::Abs)
                .map_err(input_error)?;
            Ok("Moved the desktop pointer.".into())
        }
        ScreenControlAction::Drag { x, y, to_x, to_y } => {
            let (x, y) = frame_point_to_desktop(*x, *y, geometry, frame_width, frame_height)?;
            let (to_x, to_y) =
                frame_point_to_desktop(*to_x, *to_y, geometry, frame_width, frame_height)?;
            enigo
                .move_mouse(x, y, Coordinate::Abs)
                .map_err(input_error)?;
            enigo
                .button(Button::Left, Direction::Press)
                .map_err(input_error)?;
            let result = (|| {
                for step in 1..=20 {
                    enigo
                        .move_mouse(
                            x + (to_x - x) * step / 20,
                            y + (to_y - y) * step / 20,
                            Coordinate::Abs,
                        )
                        .map_err(input_error)?;
                    thread::sleep(Duration::from_millis(20));
                }
                Ok(())
            })();
            let release = enigo
                .button(Button::Left, Direction::Release)
                .map_err(input_error);
            result.and(release)?;
            Ok("Dispatched a pointer drag.".into())
        }
        ScreenControlAction::Type { text } => {
            enigo.text(text).map_err(input_error)?;
            Ok("Typed the requested text.".into())
        }
        ScreenControlAction::Key { key, modifiers } => {
            let key = key_from_name(key).ok_or_else(|| "Unsupported key.".to_string())?;
            let keys = modifiers
                .iter()
                .map(|modifier| match modifier.as_str() {
                    "shift" => Ok(Key::Shift),
                    "ctrl" => Ok(Key::Control),
                    "alt" => Ok(Key::Alt),
                    "meta" => Ok(Key::Meta),
                    _ => Err("Unsupported key modifier.".to_string()),
                })
                .collect::<Result<Vec<_>, _>>()?;
            for (index, modifier) in keys.iter().enumerate() {
                if let Err(error) = enigo.key(*modifier, Direction::Press) {
                    for held in keys[..index].iter().rev() {
                        let _ = enigo.key(*held, Direction::Release);
                    }
                    return Err(input_error(error));
                }
            }
            let key_result = enigo.key(key, Direction::Click).map_err(input_error);
            for modifier in keys.iter().rev() {
                let _ = enigo.key(*modifier, Direction::Release);
            }
            key_result?;
            Ok("Pressed the requested key.".into())
        }
        ScreenControlAction::Scroll {
            x,
            y,
            direction,
            amount,
        } => {
            let (x, y) = frame_point_to_desktop(*x, *y, geometry, frame_width, frame_height)?;
            enigo
                .move_mouse(x, y, Coordinate::Abs)
                .map_err(input_error)?;
            let amount = if matches!(direction.as_str(), "up" | "left") {
                -*amount
            } else {
                *amount
            };
            let axis = if matches!(direction.as_str(), "left" | "right") {
                Axis::Horizontal
            } else {
                Axis::Vertical
            };
            enigo.scroll(amount, axis).map_err(input_error)?;
            Ok("Scrolled at the requested screen position.".into())
        }
    }
}

fn spawn_desktop_input_worker(
    geometry: ControlGeometry,
    #[cfg(target_os = "linux")] portal_input: Option<PortalInput>,
    #[cfg(target_os = "linux")] portal_cursor_position: Option<Arc<Mutex<Option<(i32, i32)>>>>,
    status: Arc<Mutex<ScreenSessionStatus>>,
) -> Result<
    (
        mpsc::Sender<ControlRequest>,
        mpsc::Receiver<Result<(), String>>,
    ),
    String,
> {
    let (action_tx, action_rx) = mpsc::channel::<ControlRequest>();
    let (ready_tx, ready_rx) = mpsc::channel::<Result<(), String>>();
    thread::Builder::new()
        .name("loom-desktop-input".into())
        .spawn(move || {
            #[cfg(target_os = "linux")]
            if let Some(input) = portal_input {
                let Some(cursor_position) = portal_cursor_position else {
                    let _ = ready_tx.send(Err(
                        "The screen portal did not provide system-pointer tracking. Desktop control remains paused.".into(),
                    ));
                    return;
                };
                let ready_deadline = Instant::now() + Duration::from_secs(5);
                let mut expected_pointer = loop {
                    if let Some(position) = *cursor_position.lock().unwrap() {
                        break position;
                    }
                    if Instant::now() >= ready_deadline {
                        let _ = ready_tx.send(Err(
                            "The screen portal did not report the visible system pointer. Desktop control remains paused.".into(),
                        ));
                        return;
                    }
                    thread::sleep(Duration::from_millis(25));
                };
                let _ = ready_tx.send(Ok(()));
                while let Ok(request) = action_rx.recv() {
                    let pointer_before = *cursor_position.lock().unwrap();
                    if pointer_before
                        .is_none_or(|position| !pointer_is_near(position, expected_pointer))
                    {
                        let message = "Desktop control paused because you moved the system pointer. Re-enable desktop control to continue.";
                        pause_desktop_control(&status, message);
                        let _ = request.reply.send(Err(message.into()));
                        continue;
                    }
                    let result = dispatch_input_request(&request, &status, || {
                        input.execute(&request, &status, &cursor_position, &mut expected_pointer)
                    });
                    if let Err(error) = &result {
                        if error.contains("you moved the system pointer") {
                            pause_desktop_control(&status, error);
                        }
                    }
                    let _ = request.reply.send(result);
                }
                return;
            }
            if cfg!(target_os = "linux") {
                let _ = ready_tx.send(Err("No input grant exists for the selected portal stream.".into()));
                return;
            }
            // Other platforms use native input. Wayland must never silently
            // create a second, unrelated permission session here.
            let mut enigo = match std::panic::catch_unwind(AssertUnwindSafe(|| {
                Enigo::new(&Settings::default())
            })) {
                Ok(Ok(enigo)) => enigo,
                Ok(Err(error)) => {
                    let _ = ready_tx.send(Err(format!(
                        "Could not initialize desktop input. Check Loom's Accessibility or input permission: {error}"
                    )));
                    return;
                }
                Err(_) => {
                    let _ = ready_tx.send(Err(
                        "The desktop input permission was dismissed or the input service stopped unexpectedly.".into(),
                    ));
                    return;
                }
            };
            // Keep the real system pointer visible and let the user take over
            // at any time. Native backends can observe its global position and
            // pause desktop input before sending another agent action.
            let mut expected_pointer = match enigo.location() {
                Ok(position) => position,
                Err(error) => {
                    let _ = ready_tx.send(Err(format!(
                        "Could not monitor the system pointer, so desktop control was paused: {error}"
                    )));
                    return;
                }
            };
            if ready_tx.send(Ok(())).is_err() {
                return;
            }
            while let Ok(request) = action_rx.recv() {
                let pointer_before = match enigo.location() {
                    Ok(position) => position,
                    Err(error) => {
                        let message = format!(
                            "Desktop control paused because Loom could not monitor the system pointer: {error}"
                        );
                        pause_desktop_control(&status, &message);
                        let _ = request.reply.send(Err(message));
                        continue;
                    }
                };
                if !pointer_is_near(pointer_before, expected_pointer) {
                    let message = "Desktop control paused because you moved the system pointer. Re-enable desktop control to continue.";
                    pause_desktop_control(&status, message);
                    let _ = request.reply.send(Err(message.into()));
                    continue;
                }

                let result = dispatch_input_request(&request, &status, || {
                    execute_control_action(
                        &mut enigo,
                        &request.action,
                        geometry,
                        request.observed.width,
                        request.observed.height,
                    )
                });
                match result {
                    Ok(dispatch) => {
                        let intended_pointer = action_pointer_target(
                            &request.action,
                            geometry,
                            request.observed.width,
                            request.observed.height,
                        )
                        .unwrap_or(expected_pointer);
                        match enigo.location() {
                            Ok(position) if pointer_is_near(position, intended_pointer) => {
                                expected_pointer = intended_pointer;
                                let _ = request.reply.send(Ok(dispatch));
                            }
                            Ok(_) => {
                                let message = "Desktop control paused because you moved the system pointer. Re-enable desktop control to continue.";
                                pause_desktop_control(&status, message);
                                let _ = request.reply.send(Err(format!(
                                    "{message} The last input may already have been sent."
                                )));
                            }
                            Err(error) => {
                                let message = format!(
                                    "Desktop control paused because Loom could not monitor the system pointer after input: {error}. The last input may already have been sent."
                                );
                                pause_desktop_control(&status, &message);
                                let _ = request.reply.send(Err(message));
                            }
                        }
                    }
                    Err(error) => {
                        let _ = request.reply.send(Err(error));
                    }
                }
            }
        })
        .map_err(|error| format!("Could not start the desktop input worker: {error}"))?;
    Ok((action_tx, ready_rx))
}

fn pointer_is_near(actual: (i32, i32), expected: (i32, i32)) -> bool {
    actual.0.abs_diff(expected.0) <= POINTER_MOVE_PAUSE_DISTANCE
        && actual.1.abs_diff(expected.1) <= POINTER_MOVE_PAUSE_DISTANCE
}

fn pause_desktop_control(status: &Mutex<ScreenSessionStatus>, message: &str) {
    let mut status = status.lock().unwrap();
    status.desktop_control_enabled = false;
    status.error = Some(message.to_string());
}

fn action_pointer_target(
    action: &ScreenControlAction,
    geometry: ControlGeometry,
    frame_width: u32,
    frame_height: u32,
) -> Result<(i32, i32), String> {
    match action {
        ScreenControlAction::Click { x, y, .. }
        | ScreenControlAction::Move { x, y }
        | ScreenControlAction::Scroll { x, y, .. } => {
            frame_point_to_desktop(*x, *y, geometry, frame_width, frame_height)
        }
        ScreenControlAction::Drag { to_x, to_y, .. } => {
            frame_point_to_desktop(*to_x, *to_y, geometry, frame_width, frame_height)
        }
        ScreenControlAction::Type { .. } | ScreenControlAction::Key { .. } => {
            Err("This action does not move the pointer.".into())
        }
    }
}

fn dispatch_input_request(
    request: &ControlRequest,
    status: &Mutex<ScreenSessionStatus>,
    execute: impl FnOnce() -> Result<String, String>,
) -> Result<ControlDispatch, String> {
    {
        let status = status.lock().unwrap();
        if status.state != "active" || !status.desktop_control_enabled {
            return Err("The screen-control session ended before input was dispatched.".into());
        }
    }
    if Instant::now() >= request.expires_at {
        return Err(format!(
            "{SCREEN_REFRESH_REQUIRED}: the queued action expired."
        ));
    }
    let message = std::panic::catch_unwind(AssertUnwindSafe(execute)).unwrap_or_else(|_| {
        Err("Desktop input stopped unexpectedly; inspect the screen before retrying.".into())
    })?;
    Ok(ControlDispatch {
        message,
        before_sequence: request.before_sequence,
        input_dispatched: true,
    })
}

fn frame_point_to_desktop(
    x: u32,
    y: u32,
    geometry: ControlGeometry,
    frame_width: u32,
    frame_height: u32,
) -> Result<(i32, i32), String> {
    validate_point(x, y, frame_width, frame_height)?;
    let screen_x = geometry.x as f64 + (x as f64 / frame_width as f64) * geometry.width as f64;
    let screen_y = geometry.y as f64 + (y as f64 / frame_height as f64) * geometry.height as f64;
    Ok((screen_x.round() as i32, screen_y.round() as i32))
}

fn key_from_name(name: &str) -> Option<Key> {
    let normalized = name.to_ascii_lowercase();
    Some(match normalized.as_str() {
        "enter" | "return" => Key::Return,
        "tab" => Key::Tab,
        "escape" | "esc" => Key::Escape,
        "backspace" => Key::Backspace,
        "delete" => Key::Delete,
        "space" => Key::Space,
        "up" => Key::UpArrow,
        "down" => Key::DownArrow,
        "left" => Key::LeftArrow,
        "right" => Key::RightArrow,
        "home" => Key::Home,
        "end" => Key::End,
        "pageup" => Key::PageUp,
        "pagedown" => Key::PageDown,
        "f1" => Key::F1,
        "f2" => Key::F2,
        "f3" => Key::F3,
        "f4" => Key::F4,
        "f5" => Key::F5,
        "f6" => Key::F6,
        "f7" => Key::F7,
        "f8" => Key::F8,
        "f9" => Key::F9,
        "f10" => Key::F10,
        "f11" => Key::F11,
        "f12" => Key::F12,
        _ if name.chars().count() == 1 => Key::Unicode(name.chars().next()?),
        _ => return None,
    })
}

fn capture_worker(
    status: Arc<Mutex<ScreenSessionStatus>>,
    latest: Arc<Mutex<Option<ScreenFrame>>>,
    observed: Arc<Mutex<VecDeque<ObservedFrame>>>,
    stop: mpsc::Receiver<()>,
    control_rx: mpsc::Receiver<ControlRequest>,
    target: Option<CaptureTarget>,
    desktop_control_enabled: bool,
) {
    let result = std::panic::catch_unwind(AssertUnwindSafe(|| {
        let target = target
            .or_else(|| default_display().map(CaptureTarget::Display))
            .ok_or_else(|| {
                "No capturable screen is available in this desktop session.".to_string()
            })?;
        let mut video_capture = match &target {
            #[cfg(any(target_os = "macos", target_os = "windows"))]
            CaptureTarget::Display(monitor) => Some(open_video_capture(monitor)?),
            #[cfg(target_os = "linux")]
            CaptureTarget::Portal => {
                Some(open_portal_video_capture(&stop, desktop_control_enabled)?)
            }
            _ => None,
        };
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        if let Some(ActiveVideoCapture {
            stream: VideoCaptureStream::Native(recorder),
            ..
        }) = video_capture.as_ref()
        {
            recorder
                .start()
                .map_err(|error| format!("Could not start the screen stream: {error}"))?;
        }
        #[cfg(target_os = "linux")]
        if desktop_control_enabled
            && matches!(target, CaptureTarget::Portal)
            && video_capture
                .as_ref()
                .is_none_or(|capture| capture.portal_input.is_none())
        {
            disable_desktop_control(&status, "The desktop did not grant pointer and keyboard control for the selected screen. Screen sharing continues read-only.".into());
        }
        let control_geometry = video_capture
            .as_ref()
            .and_then(|capture| capture.control_geometry)
            .or_else(|| target.control_geometry());
        let capture_bounds = video_capture
            .as_ref()
            .and_then(|capture| capture.capture_bounds)
            .or_else(|| control_geometry.map(CaptureBounds::from));
        status.lock().unwrap().capture_bounds = capture_bounds;
        let input_granted =
            desktop_control_enabled && status.lock().unwrap().desktop_control_enabled;
        let (input_tx, input_ready) = if input_granted {
            if control_geometry.is_none() {
                return Err("The selected capture source does not expose desktop coordinates. Choose a monitor source and restart the session.".into());
            }
            let (input_tx, input_ready) = spawn_desktop_input_worker(
                control_geometry.expect("checked above"),
                #[cfg(target_os = "linux")]
                video_capture
                    .as_mut()
                    .and_then(|capture| capture.portal_input.take()),
                #[cfg(target_os = "linux")]
                video_capture
                    .as_ref()
                    .and_then(|capture| capture.portal_cursor_position.clone()),
                status.clone(),
            )?;
            (Some(input_tx), Some(input_ready))
        } else {
            (None, None)
        };
        let mut input_is_ready = !input_granted;
        // Revoke input and clear model observations before capture/portal
        // cleanup on every exit, including errors and expiry.
        let _control_lease = ControlLease {
            status: status.clone(),
            observed: observed.clone(),
        };

        let started = Instant::now();
        let first_frame_deadline = started + Duration::from_secs(20);
        let mut last_frame = Instant::now() - MIN_FRAME_INTERVAL;
        let mut pending_video_frame = None;
        let mut previous_hash: Option<[u8; 32]> = None;
        let mut source_dimensions = None;
        loop {
            observed
                .lock()
                .unwrap()
                .retain(|frame| frame.observed_at.elapsed() < MAX_OBSERVATION_AGE);
            let stop_requested = match stop.try_recv() {
                Ok(()) | Err(mpsc::TryRecvError::Disconnected) => true,
                Err(mpsc::TryRecvError::Empty) => false,
            };
            if started.elapsed() >= MAX_SESSION_AGE || stop_requested {
                break;
            }
            if !input_is_ready {
                if let Some(input_ready) = input_ready.as_ref() {
                    match input_ready.try_recv() {
                        Ok(Ok(())) => {
                            input_is_ready = true;
                            activate_if_frame_ready(&status, input_is_ready);
                        }
                        Ok(Err(error)) => {
                            disable_desktop_control(
                                &status,
                                format!("Desktop input was not granted ({error}). Screen sharing continues in read-only mode."),
                            );
                            input_is_ready = true;
                        }
                        Err(mpsc::TryRecvError::Disconnected) => {
                            disable_desktop_control(
                                &status,
                                "The desktop input permission flow stopped. Screen sharing continues in read-only mode.".into(),
                            );
                            input_is_ready = true;
                        }
                        Err(mpsc::TryRecvError::Empty) => {}
                    }
                }
            }
            if input_is_ready {
                if let Some(input_tx) = input_tx.as_ref() {
                    loop {
                        match control_rx.try_recv() {
                            Ok(request) => {
                                let Some(frame) = latest.lock().unwrap().clone() else {
                                    let _ = request.reply.send(Err("The current screen frame is unavailable. Refresh before acting.".into()));
                                    continue;
                                };
                                if let Err(error) = validate_observed_action(
                                    &request.action,
                                    &request.observed,
                                    &frame,
                                    request.expires_at,
                                ) {
                                    let _ = request.reply.send(Err(error));
                                    continue;
                                }
                                let forwarded = ControlRequest {
                                    before_sequence: frame.sequence,
                                    ..request
                                };
                                if let Err(error) = input_tx.send(forwarded) {
                                    let _ = error
                                        .0
                                        .reply
                                        .send(Err("The desktop input worker has stopped.".into()));
                                }
                            }
                            Err(mpsc::TryRecvError::Disconnected)
                            | Err(mpsc::TryRecvError::Empty) => {
                                break;
                            }
                        }
                    }
                }
            }
            let image = if let Some(capture) = video_capture.as_ref() {
                match capture.frames.recv_timeout(Duration::from_millis(100)) {
                    Ok(mut frame) => {
                        // Drain queued portal buffers so analysis uses the newest image.
                        #[cfg(target_os = "linux")]
                        while let Ok(next) = capture.frames.try_recv() {
                            frame = next;
                        }
                        // Keep the newest buffer until it is due. A compositor
                        // may send only one buffer when a static screen changes.
                        pending_video_frame = Some(frame);
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {
                        if previous_hash.is_none() && Instant::now() >= first_frame_deadline {
                            return Err(
                                "The capture source did not provide a frame. Check the system capture permission and retry.".into(),
                            );
                        }
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => {
                        return Err("The system screen stream ended unexpectedly.".into());
                    }
                }
                let Some(frame) = take_paced_frame(&mut pending_video_frame, last_frame.elapsed())
                else {
                    continue;
                };
                xcap_frame_to_image(frame)?
            } else {
                let until_next_frame = MIN_FRAME_INTERVAL.saturating_sub(last_frame.elapsed());
                if !until_next_frame.is_zero() {
                    match stop.recv_timeout(until_next_frame.min(Duration::from_millis(100))) {
                        Ok(()) | Err(mpsc::RecvTimeoutError::Disconnected) => break,
                        Err(mpsc::RecvTimeoutError::Timeout) => continue,
                    }
                }
                target.capture_image()?
            };
            let dimensions = (image.width(), image.height());
            if source_dimensions.is_some_and(|previous| previous != dimensions)
                && status.lock().unwrap().desktop_control_enabled
            {
                disable_desktop_control(&status, "The shared screen's size changed. Screen sharing continues read-only; restart the session to remap desktop input.".into());
            }
            source_dimensions = Some(dimensions);
            last_frame = Instant::now();
            update_latest_frame(&status, &latest, &mut previous_hash, image)?;
            activate_if_frame_ready(&status, input_is_ready);
        }
        drop(_control_lease);
        // Revoke before closing either the input channel or the portal.
        drop(input_tx);
        let cleanup_error = video_capture
            .as_ref()
            .map(|capture| capture.cleanup_error.clone());
        drop(video_capture);
        if let Some(error) = cleanup_error.and_then(|shared| shared.lock().unwrap().clone()) {
            return Err(error);
        }
        *latest.lock().unwrap() = None;
        let mut current_status = status.lock().unwrap();
        if current_status.state != "error" {
            current_status.state = "stopped".into();
        }
        Ok(())
    }));

    match result {
        Ok(Ok(())) => {}
        Ok(Err(message)) => {
            *latest.lock().unwrap() = None;
            let stopped_by_user = status.lock().unwrap().state == "stopping"
                && message
                    .to_ascii_lowercase()
                    .contains("screen capture was stopped");
            if stopped_by_user {
                let mut current_status = status.lock().unwrap();
                current_status.state = "stopped".into();
                current_status.error = None;
            } else {
                fail(&status, message);
            }
        }
        Err(_) => {
            *latest.lock().unwrap() = None;
            fail(
                &status,
                if desktop_control_enabled {
                    "The desktop input permission was dismissed or the input service stopped unexpectedly.".into()
                } else {
                    "The system capture dialog was dismissed or the capture service stopped unexpectedly.".into()
                },
            );
        }
    }
}

fn disable_desktop_control(status: &Mutex<ScreenSessionStatus>, reason: String) {
    let mut status = status.lock().unwrap();
    status.desktop_control_enabled = false;
    status.error = Some(reason);
    if status.state == "starting" && status.frame_sequence > 0 {
        status.state = "active".into();
    }
}

fn activate_if_frame_ready(status: &Mutex<ScreenSessionStatus>, input_ready: bool) {
    if !input_ready {
        return;
    }
    let mut status = status.lock().unwrap();
    if status.state == "starting" && status.frame_sequence > 0 {
        status.state = "active".into();
    }
}

// Pacing must retain a change rather than discard the final buffer of a burst.
fn take_paced_frame<T>(pending: &mut Option<T>, elapsed: Duration) -> Option<T> {
    if elapsed >= MIN_FRAME_INTERVAL {
        pending.take()
    } else {
        None
    }
}

fn update_latest_frame(
    status: &Mutex<ScreenSessionStatus>,
    latest: &Mutex<Option<ScreenFrame>>,
    previous_hash: &mut Option<[u8; 32]>,
    image: RgbaImage,
) -> Result<(), String> {
    let image = imageops::thumbnail(&image, 1280, 720);
    let (width, height) = (image.width(), image.height());
    let rgb = DynamicImage::ImageRgba8(image).to_rgb8();
    let mut hasher = Sha256::new();
    hasher.update(width.to_be_bytes());
    hasher.update(height.to_be_bytes());
    hasher.update(rgb.as_raw());
    let hash: [u8; 32] = hasher.finalize().into();
    let captured_at_ms = now_ms();
    // A captured sample is a new observation even when its pixels match the
    // prior sample. Reuse the JPEG and decoded pixels in that case so the
    // sequence stays current without spending time recompressing an identical
    // image or implying that the screen visibly changed.
    let changed = *previous_hash != Some(hash);
    let previous = latest.lock().unwrap().clone();
    let (data_url, pixels) = if changed || previous.is_none() {
        (encode_jpeg_data_url(&rgb)?, Arc::new(rgb))
    } else {
        let previous = previous.expect("checked above");
        (previous.data_url, previous.pixels)
    };
    let mut current_status = status.lock().unwrap();
    current_status.frame_sequence += 1;
    current_status.last_frame_at_ms = Some(captured_at_ms);
    let sequence = current_status.frame_sequence;
    *latest.lock().unwrap() = Some(ScreenFrame {
        sequence,
        captured_at_ms,
        width,
        height,
        data_url,
        pixels,
    });
    *previous_hash = Some(hash);
    Ok(())
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn open_video_capture(monitor: &Monitor) -> Result<ActiveVideoCapture, String> {
    let (recorder, frames) = monitor
        .video_recorder_with_options(
            VideoRecorderOptions::default()
                .fps(CAPTURE_FPS)
                .channel_capacity(1)
                .captures_cursor(true)
                .excludes_own_windows(false),
        )
        .map_err(|error| format!("Could not open the native screen capture: {error}"))?;

    let geometry = ControlGeometry {
        x: monitor
            .x()
            .map_err(|error| format!("Could not read display coordinates: {error}"))?,
        y: monitor
            .y()
            .map_err(|error| format!("Could not read display coordinates: {error}"))?,
        width: monitor
            .width()
            .map_err(|error| format!("Could not read display width: {error}"))?,
        height: monitor
            .height()
            .map_err(|error| format!("Could not read display height: {error}"))?,
    };
    Ok(ActiveVideoCapture {
        frames,
        stream: VideoCaptureStream::Native(recorder),
        control_geometry: Some(geometry),
        capture_bounds: Some(geometry.into()),
        cleanup_error: Arc::new(Mutex::new(None)),
        #[cfg(target_os = "linux")]
        portal_input: None,
        #[cfg(target_os = "linux")]
        portal_cursor_position: None,
    })
}

#[cfg(target_os = "linux")]
fn open_portal_video_capture(
    stop: &mpsc::Receiver<()>,
    desktop_control_enabled: bool,
) -> Result<ActiveVideoCapture, String> {
    let wayland::PortalConnection {
        runtime,
        session,
        remote,
        stream,
        input,
    } = wayland::open_session(stop, desktop_control_enabled)?;
    let node_id = stream.pipe_wire_node_id();
    let control_geometry = stream.size().and_then(|(width, height)| {
        Some(ControlGeometry {
            x: 0,
            y: 0,
            width: u32::try_from(width).ok()?,
            height: u32::try_from(height).ok()?,
        })
    });
    let capture_bounds =
        stream
            .position()
            .zip(stream.size())
            .and_then(|((x, y), (width, height))| {
                Some(CaptureBounds {
                    x,
                    y,
                    width: u32::try_from(width).ok()?,
                    height: u32::try_from(height).ok()?,
                })
            });

    let (frame_sender, frames) = mpsc::sync_channel(2);
    let cursor_position = desktop_control_enabled.then(|| Arc::new(Mutex::new(None)));
    let (stop_sender, stop_receiver) = channel::channel();
    let (ready_sender, ready_receiver) = mpsc::channel();
    let stream_origin = capture_bounds
        .map(|bounds| (bounds.x, bounds.y))
        .unwrap_or((0, 0));
    let cursor_position_for_worker = cursor_position.clone();
    let worker = match thread::Builder::new()
        .name("loom-pipewire-capture".into())
        .spawn(move || {
            portal_pipewire_worker(
                remote,
                node_id,
                frame_sender,
                stop_receiver,
                ready_sender,
                cursor_position_for_worker,
                stream_origin,
                desktop_control_enabled,
            )
        }) {
        Ok(worker) => worker,
        Err(error) => {
            let close_error = runtime
                .block_on(close_portal_session(&session))
                .err()
                .map(|close_error| format!(" Portal cleanup failed: {close_error}"))
                .unwrap_or_default();
            return Err(format!(
                "Could not start the PipeWire capture loop: {error}.{close_error}"
            ));
        }
    };

    let mut pipewire_worker = Some(worker);
    let ready_deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if matches!(
            stop.try_recv(),
            Ok(()) | Err(mpsc::TryRecvError::Disconnected)
        ) {
            let close_error = runtime.block_on(close_portal_session(&session)).err();
            let _ = stop_sender.send(());
            if let Some(worker) = pipewire_worker.take() {
                let _ = worker.join();
            }
            return Err(close_error.map_or_else(
                || "Screen capture was stopped.".into(),
                |error| format!("The screen session stop was not confirmed: {error}"),
            ));
        }
        match ready_receiver.recv_timeout(Duration::from_millis(100)) {
            Ok(Ok(())) => break,
            Ok(Err(error)) => {
                let close_error = runtime.block_on(close_portal_session(&session)).err();
                let _ = stop_sender.send(());
                if let Some(worker) = pipewire_worker.take() {
                    let _ = worker.join();
                }
                return Err(close_error.map_or(error.clone(), |close_error| format!(
                    "{error}; the desktop portal also failed to close its screen session: {close_error}"
                )));
            }
            Err(mpsc::RecvTimeoutError::Timeout) if Instant::now() < ready_deadline => {}
            Err(error) => {
                let close_error = runtime.block_on(close_portal_session(&session)).err();
                let _ = stop_sender.send(());
                if let Some(worker) = pipewire_worker.take() {
                    let _ = worker.join();
                }
                let message = format!("PipeWire did not start the capture stream: {error}");
                return Err(close_error.map_or(message.clone(), |close_error| format!(
                    "{message}; the desktop portal also failed to close its screen session: {close_error}"
                )));
            }
        }
    }
    let worker = pipewire_worker.take().expect("PipeWire worker is present");

    let close_session: Box<dyn FnOnce() -> Result<(), String> + Send> =
        Box::new(move || runtime.block_on(close_portal_session(&session)));
    Ok(ActiveVideoCapture {
        frames,
        stream: VideoCaptureStream::Portal {
            stop: stop_sender,
            worker: Some(worker),
            close_session: Some(close_session),
        },
        control_geometry,
        capture_bounds,
        portal_input: input,
        portal_cursor_position: cursor_position,
        cleanup_error: Arc::new(Mutex::new(None)),
    })
}

#[cfg(target_os = "linux")]
async fn close_portal_session(session: &wayland::PortalSession) -> Result<(), String> {
    tokio::time::timeout(Duration::from_secs(3), session.close())
        .await
        .map_err(|_| {
            "GNOME did not confirm closing the screen session within 3 seconds.".to_string()
        })?
        .map_err(|error| format!("{error}"))
}

#[cfg(target_os = "linux")]
async fn await_portal_operation<'a, T, E, F>(
    stop: &'a mpsc::Receiver<()>,
    operation: F,
    failure: &'static str,
) -> Result<T, String>
where
    F: Future<Output = Result<T, E>> + 'a,
    E: Display,
{
    tokio::select! {
        result = operation => result.map_err(|error| format!("{failure}: {error}")),
        _ = wait_for_capture_stop(stop) => Err("Screen capture was stopped.".into()),
    }
}

#[cfg(target_os = "linux")]
async fn wait_for_capture_stop(stop: &mpsc::Receiver<()>) {
    loop {
        if matches!(
            stop.try_recv(),
            Ok(()) | Err(mpsc::TryRecvError::Disconnected)
        ) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

#[cfg(target_os = "linux")]
fn portal_pipewire_worker(
    remote: std::os::fd::OwnedFd,
    node_id: u32,
    frames: mpsc::SyncSender<Frame>,
    stop: channel::Receiver<()>,
    ready: mpsc::Sender<Result<(), String>>,
    cursor_position: Option<Arc<Mutex<Option<(i32, i32)>>>>,
    stream_origin: (i32, i32),
    track_cursor: bool,
) {
    let result = std::panic::catch_unwind(AssertUnwindSafe(|| {
        pipewire::init();
        let main_loop = MainLoopRc::new(None)
            .map_err(|error| format!("Could not initialize PipeWire: {error}"))?;
        let context = ContextRc::new(&main_loop, None)
            .map_err(|error| format!("Could not create PipeWire context: {error}"))?;
        let core = context
            .connect_fd_rc(remote, None)
            .map_err(|error| format!("Could not connect to the screen stream: {error}"))?;
        let stream = StreamRc::new(
            core,
            "Loom Screen Session",
            properties::properties! {
                *MEDIA_TYPE => "Video",
                *MEDIA_CATEGORY => "Capture",
                *MEDIA_ROLE => "Screen",
            },
        )
        .map_err(|error| format!("Could not create the PipeWire stream: {error}"))?;
        let mut last_image_frame = Instant::now() - MIN_FRAME_INTERVAL;
        let listener = stream
            .add_local_listener_with_user_data(VideoInfoRaw::default())
            .param_changed(|_, format, id, param| {
                let Some(param) = param else { return };
                if id != ParamType::Format.as_raw() {
                    return;
                }
                let Ok((media_type, subtype)) = format_utils::parse_format(param) else {
                    return;
                };
                if media_type == MediaType::Video && subtype == MediaSubtype::Raw {
                    if let Err(error) = format.parse(param) {
                        eprintln!("Loom screen format negotiation failed: {error}");
                    }
                }
            })
            .process(move |stream, format| {
                let Some(mut buffer) = stream.dequeue_buffer() else {
                    return;
                };
                if let (Some(cursor_position), Some(cursor)) =
                    (cursor_position.as_ref(), buffer.find_meta::<MetaCursor>())
                {
                    if cursor.id() != 0 {
                        let point = cursor.position();
                        *cursor_position.lock().unwrap() =
                            Some((point.x - stream_origin.0, point.y - stream_origin.1));
                    }
                }
                // Request frequent cursor metadata for human takeover, while
                // retaining the existing low-cost cadence for image frames.
                if track_cursor && last_image_frame.elapsed() < MIN_FRAME_INTERVAL {
                    return;
                }
                let datas = buffer.datas_mut();
                let Some(data) = datas.first_mut() else {
                    return;
                };
                let size = format.size();
                if size.width == 0 || size.height == 0 || size.width > 8192 || size.height > 8192 {
                    return;
                }
                let chunk = data.chunk();
                let (offset, chunk_size, stride) = (
                    chunk.offset() as usize,
                    chunk.size() as usize,
                    chunk.stride(),
                );
                let Some(bytes) = data.data() else { return };
                let Some(rgba) = pipewire_rgba_frame(
                    bytes,
                    offset,
                    chunk_size,
                    stride,
                    size.width,
                    size.height,
                    format.format(),
                ) else {
                    return;
                };
                let _ = frames.try_send(Frame::new(size.width, size.height, rgba));
                last_image_frame = Instant::now();
            })
            .register()
            .map_err(|error| format!("Could not register PipeWire stream: {error}"))?;

        let capture_fps = if track_cursor { 15 } else { CAPTURE_FPS };
        let object = pod::object!(
            SpaTypes::ObjectParamFormat,
            ParamType::EnumFormat,
            pod::property!(FormatProperties::MediaType, Id, MediaType::Video),
            pod::property!(FormatProperties::MediaSubtype, Id, MediaSubtype::Raw),
            pod::property!(
                FormatProperties::VideoFormat,
                Choice,
                Enum,
                Id,
                VideoFormat::RGB,
                VideoFormat::RGBA,
                VideoFormat::RGBx,
                VideoFormat::BGRx
            ),
            pod::property!(
                FormatProperties::VideoSize,
                Choice,
                Range,
                Rectangle,
                Rectangle {
                    width: 1280,
                    height: 720
                },
                Rectangle {
                    width: 1,
                    height: 1
                },
                Rectangle {
                    width: 1920,
                    height: 1080
                }
            ),
            pod::property!(
                FormatProperties::VideoFramerate,
                Choice,
                Range,
                Fraction,
                Fraction {
                    num: capture_fps,
                    denom: 1
                },
                Fraction { num: 0, denom: 1 },
                Fraction {
                    num: capture_fps,
                    denom: 1
                }
            ),
        );
        let pod_bytes = PodSerializer::serialize(
            std::io::Cursor::new(Vec::new()),
            &pod::Value::Object(object),
        )
        .map_err(|error| format!("Could not describe the screen format: {error}"))?
        .0
        .into_inner();
        let format_pod = Pod::from_bytes(&pod_bytes)
            .ok_or_else(|| "Could not encode the PipeWire screen format.".to_string())?;
        let cursor_metadata_bytes = if track_cursor {
            let cursor_metadata = pod::object!(
                SpaTypes::ObjectParamMeta,
                ParamType::Meta,
                Property::new(
                    SPA_PARAM_META_type,
                    pod::Value::Id(pipewire::spa::utils::Id(SPA_META_Cursor)),
                ),
                Property::new(
                    SPA_PARAM_META_size,
                    pod::Value::Int(
                        std::mem::size_of::<pipewire::spa::sys::spa_meta_cursor>() as i32,
                    ),
                ),
            );
            let cursor_bytes = PodSerializer::serialize(
                std::io::Cursor::new(Vec::new()),
                &pod::Value::Object(cursor_metadata),
            )
            .map_err(|error| format!("Could not describe cursor metadata: {error}"))?
            .0
            .into_inner();
            Some(cursor_bytes)
        } else {
            None
        };
        let mut params = vec![format_pod];
        if let Some(cursor_metadata_bytes) = cursor_metadata_bytes.as_ref() {
            let cursor_pod = Pod::from_bytes(cursor_metadata_bytes)
                .ok_or_else(|| "Could not encode PipeWire cursor metadata.".to_string())?;
            params.push(cursor_pod);
        }
        stream
            .connect(
                PipeWireDirection::Input,
                Some(node_id),
                StreamFlags::AUTOCONNECT | StreamFlags::MAP_BUFFERS,
                params.as_mut_slice(),
            )
            .map_err(|error| format!("Could not connect the PipeWire stream: {error}"))?;

        let stop_loop = main_loop.clone();
        let stop_stream = stream.clone();
        let _stop_receiver = stop.attach(main_loop.loop_(), move |_| {
            let _ = stop_stream.set_active(false);
            let _ = stop_stream.flush(true);
            stop_loop.quit();
        });
        let _listener = listener;
        let _ = ready.send(Ok(()));
        main_loop.run();
        Ok(())
    }));
    match result {
        Ok(Ok(())) => {}
        Ok(Err(error)) => {
            let _ = ready.send(Err(error));
        }
        Err(_) => {
            let _ = ready.send(Err(
                "The PipeWire capture service stopped unexpectedly.".into()
            ));
        }
    }
}

#[cfg(target_os = "linux")]
fn pipewire_rgba_frame(
    data: &[u8],
    offset: usize,
    chunk_size: usize,
    stride: i32,
    width: u32,
    height: u32,
    format: VideoFormat,
) -> Option<Vec<u8>> {
    let bytes_per_pixel = match format {
        VideoFormat::RGB => 3,
        VideoFormat::RGBA | VideoFormat::RGBx | VideoFormat::BGRx => 4,
        _ => return None,
    };
    let width = width as usize;
    let height = height as usize;
    let row_bytes = width.checked_mul(bytes_per_pixel)?;
    let row_stride = usize::try_from(stride)
        .ok()
        .filter(|stride| *stride >= row_bytes)
        .unwrap_or(row_bytes);
    let end = offset.checked_add(chunk_size)?;
    let required = offset
        .checked_add(row_stride.checked_mul(height.saturating_sub(1))?)?
        .checked_add(row_bytes)?;
    if end > data.len() || required > end {
        return None;
    }

    let mut rgba = Vec::with_capacity(width.checked_mul(height)?.checked_mul(4)?);
    for row in 0..height {
        let row_start = offset.checked_add(row.checked_mul(row_stride)?)?;
        let packed = &data[row_start..row_start + row_bytes];
        match format {
            VideoFormat::RGB => {
                for pixel in packed.chunks_exact(3) {
                    rgba.extend_from_slice(&[pixel[0], pixel[1], pixel[2], 255]);
                }
            }
            VideoFormat::RGBA => rgba.extend_from_slice(packed),
            VideoFormat::RGBx => {
                for pixel in packed.chunks_exact(4) {
                    rgba.extend_from_slice(&[pixel[0], pixel[1], pixel[2], 255]);
                }
            }
            VideoFormat::BGRx => {
                for pixel in packed.chunks_exact(4) {
                    rgba.extend_from_slice(&[pixel[2], pixel[1], pixel[0], 255]);
                }
            }
            _ => return None,
        }
    }
    Some(rgba)
}

fn default_display() -> Option<Monitor> {
    let displays = Monitor::all().ok()?;
    let primary = displays
        .iter()
        .find(|display| display.is_primary().unwrap_or(false))
        .cloned();
    primary.or_else(|| displays.into_iter().next())
}

#[cfg(target_os = "linux")]
fn is_wayland_session() -> bool {
    std::env::var("XDG_SESSION_TYPE").is_ok_and(|value| value.eq_ignore_ascii_case("wayland"))
        || std::env::var_os("WAYLAND_DISPLAY").is_some()
}

#[cfg(not(target_os = "linux"))]
fn is_wayland_session() -> bool {
    false
}

fn xcap_frame_to_image(frame: xcap::Frame) -> Result<RgbaImage, String> {
    if frame.width == 0 || frame.height == 0 || frame.width > 8192 || frame.height > 8192 {
        return Err("The screen capture backend returned invalid frame dimensions.".into());
    }
    let expected = frame.width as usize * frame.height as usize * 4;
    if frame.raw.len() != expected {
        return Err("The screen capture backend returned an incomplete frame.".into());
    }
    RgbaImage::from_raw(frame.width, frame.height, frame.raw)
        .ok_or_else(|| "The screen frame could not be decoded.".into())
}

fn fail(status: &Mutex<ScreenSessionStatus>, message: String) {
    let mut status = status.lock().unwrap();
    if status.state == "stopping" {
        status.state = "stopped".into();
        status.error = None;
    } else {
        status.state = "error".into();
        status.error = Some(message);
    }
}

fn encode_jpeg_data_url(image: &image::RgbImage) -> Result<String, String> {
    let mut bytes = Vec::new();
    JpegEncoder::new_with_quality(&mut bytes, 72)
        .encode_image(&DynamicImage::ImageRgb8(image.clone()))
        .map_err(|error| format!("Could not encode the screen frame: {error}"))?;
    if bytes.len() > MAX_JPEG_BYTES {
        bytes.clear();
        JpegEncoder::new_with_quality(&mut bytes, 48)
            .encode_image(&DynamicImage::ImageRgb8(image.clone()))
            .map_err(|error| format!("Could not encode the screen frame: {error}"))?;
    }
    if bytes.len() > MAX_JPEG_BYTES {
        return Err(
            "This screen frame is too large to share. Reduce display resolution and retry.".into(),
        );
    }
    Ok(format!(
        "data:image/jpeg;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[cfg(test)]
mod desktop_tests {
    use super::*;
    use image::Rgb;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn desktop_pacing_keeps_the_last_changed_buffer() {
        let mut pending = Some(1);
        assert_eq!(
            take_paced_frame(&mut pending, Duration::from_millis(10)),
            None
        );
        pending = Some(2); // newest change wins, even when no more buffers arrive
        assert_eq!(take_paced_frame(&mut pending, MIN_FRAME_INTERVAL), Some(2));
        assert_eq!(pending, None);
    }

    fn frame(sequence: u64) -> ScreenFrame {
        ScreenFrame {
            sequence,
            captured_at_ms: now_ms(),
            width: 200,
            height: 120,
            data_url: "data:image/jpeg;base64,mock".into(),
            pixels: Arc::new(RgbImage::from_pixel(200, 120, Rgb([40, 40, 40]))),
        }
    }

    fn click() -> ScreenControlAction {
        ScreenControlAction::Click {
            x: 40,
            y: 40,
            button: "left".into(),
            count: 1,
        }
    }

    fn active_status() -> ScreenSessionStatus {
        ScreenSessionStatus {
            id: "session".into(),
            conversation_id: Some("conversation".into()),
            agent_ids: vec!["lead".into()],
            state: "active".into(),
            frame_sequence: 1,
            last_frame_at_ms: Some(now_ms()),
            error: None,
            started_at_ms: now_ms(),
            desktop_control_enabled: true,
            capture_bounds: None,
        }
    }

    #[test]
    fn identical_captured_samples_advance_sequence_without_reencoding() {
        let status = Mutex::new(ScreenSessionStatus {
            id: "session".into(),
            conversation_id: Some("conversation".into()),
            agent_ids: vec!["lead".into()],
            state: "active".into(),
            frame_sequence: 0,
            last_frame_at_ms: None,
            error: None,
            started_at_ms: now_ms(),
            desktop_control_enabled: true,
            capture_bounds: None,
        });
        let latest = Mutex::new(None);
        let mut previous_hash = None;
        let sample = RgbaImage::from_pixel(8, 8, image::Rgba([25, 50, 75, 255]));

        update_latest_frame(&status, &latest, &mut previous_hash, sample.clone()).unwrap();
        let first = latest.lock().unwrap().clone().unwrap();
        update_latest_frame(&status, &latest, &mut previous_hash, sample).unwrap();
        let second = latest.lock().unwrap().clone().unwrap();

        assert_eq!(first.sequence, 1);
        assert_eq!(second.sequence, 2);
        assert_eq!(status.lock().unwrap().frame_sequence, 2);
        assert_eq!(first.data_url, second.data_url);
        assert!(Arc::ptr_eq(&first.pixels, &second.pixels));
    }

    #[test]
    fn desktop_guard_accepts_animation_elsewhere_but_rejects_target_change() {
        let original = frame(1);
        let mut animated = frame(30);
        for y in 80..120 {
            for x in 100..200 {
                Arc::make_mut(&mut animated.pixels).put_pixel(x, y, Rgb([240, 240, 240]));
            }
        }
        let deadline = Instant::now() + MAX_OBSERVATION_AGE;
        assert!(validate_observed_action(&click(), &original, &animated, deadline).is_ok());
        for y in 25..55 {
            for x in 25..55 {
                Arc::make_mut(&mut animated.pixels).put_pixel(x, y, Rgb([240, 240, 240]));
            }
        }
        let error = validate_observed_action(&click(), &original, &animated, deadline).unwrap_err();
        assert!(needs_screen_refresh(&error));
        assert!(error.contains("target area changed"));
    }

    #[test]
    fn desktop_guard_rejects_expired_resized_and_invalid_actions() {
        let original = frame(1);
        assert!(validate_observed_action(&click(), &original, &original, Instant::now()).is_err());
        let mut resized = frame(2);
        resized.width = 100;
        assert!(validate_observed_action(
            &click(),
            &original,
            &resized,
            Instant::now() + MAX_OBSERVATION_AGE
        )
        .is_err());
        let outside = ScreenControlAction::Drag {
            x: 20,
            y: 20,
            to_x: 200,
            to_y: 50,
        };
        assert!(validate_control_action(&outside, 200, 120).is_err());
        let invalid = ScreenControlAction::Click {
            x: 20,
            y: 20,
            button: "left".into(),
            count: 0,
        };
        assert!(validate_control_action(&invalid, 200, 120).is_err());
    }

    #[test]
    fn desktop_keyboard_refuses_a_replaced_scene() {
        let original = frame(1);
        let mut changed = frame(2);
        changed.pixels = Arc::new(RgbImage::from_pixel(200, 120, Rgb([240, 240, 240])));
        let action = ScreenControlAction::Type {
            text: "hello".into(),
        };
        assert!(validate_observed_action(
            &action,
            &original,
            &changed,
            Instant::now() + MAX_OBSERVATION_AGE
        )
        .is_err());
    }

    #[test]
    fn desktop_mock_dispatch_allows_twenty_actions_and_stop_revokes_access() {
        let status = Arc::new(Mutex::new(active_status()));
        let latest = Arc::new(Mutex::new(Some(frame(1))));
        let (stop, _stop_rx) = mpsc::channel();
        let (control, control_rx) = mpsc::channel::<ControlRequest>();
        let manager = ScreenCaptureManager {
            session: Mutex::new(Some(SessionEntry {
                status: status.clone(),
                latest: latest.clone(),
                observed: Arc::new(Mutex::new(VecDeque::new())),
                stop,
                control,
                worker: None,
            })),
            targets: Default::default(),
        };
        let dispatched = Arc::new(AtomicUsize::new(0));
        let count = dispatched.clone();
        let worker_status = status.clone();
        let worker = thread::spawn(move || {
            while let Ok(mut request) = control_rx.recv() {
                let current = latest.lock().unwrap().clone().unwrap();
                let result = validate_observed_action(
                    &request.action,
                    &request.observed,
                    &current,
                    request.expires_at,
                )
                .and_then(|()| {
                    request.before_sequence = current.sequence;
                    dispatch_input_request(&request, &worker_status, || {
                        count.fetch_add(1, Ordering::SeqCst);
                        Ok("mock dispatch".into())
                    })
                });
                let _ = request.reply.send(result);
            }
        });
        let agents = vec!["lead".into()];
        // Snapshot for the UI alone must not authorize an unseen model frame.
        manager.snapshot("session").unwrap();
        assert!(manager
            .control_action("session", "conversation", &agents, 1, click())
            .is_err());
        manager
            .latest_for_request("session", "conversation", &agents)
            .unwrap();
        {
            let session = manager.session.lock().unwrap();
            let entry = session.as_ref().unwrap();
            let mut animated = frame(30);
            Arc::make_mut(&mut animated.pixels).put_pixel(160, 100, Rgb([250, 250, 250]));
            *entry.latest.lock().unwrap() = Some(animated);
        }
        for _ in 0..20 {
            let result = manager
                .control_action("session", "conversation", &agents, 1, click())
                .unwrap();
            assert!(result.input_dispatched);
            assert_eq!(result.before_sequence, 30);
        }
        assert!(manager
            .control_action("session", "other conversation", &agents, 1, click())
            .is_err());
        assert!(manager
            .control_action(
                "session",
                "conversation",
                &["other lead".into()],
                1,
                click()
            )
            .is_err());
        assert!(manager
            .control_action("old session", "conversation", &agents, 1, click())
            .is_err());
        manager.stop("session").unwrap();
        assert!(manager
            .control_action("session", "conversation", &agents, 1, click())
            .is_err());
        assert_eq!(dispatched.load(Ordering::SeqCst), 20);
        drop(manager);
        worker.join().unwrap();
    }

    #[test]
    fn desktop_queued_input_never_runs_after_stop_or_expiry() {
        let status = Mutex::new(active_status());
        let (reply, _) = mpsc::sync_channel(1);
        let mut request = ControlRequest {
            action: click(),
            observed: frame(1),
            expires_at: Instant::now() + Duration::from_secs(5),
            before_sequence: 1,
            reply,
        };
        status.lock().unwrap().state = "stopping".into();
        assert!(dispatch_input_request(&request, &status, || panic!("stopped input ran")).is_err());
        status.lock().unwrap().state = "active".into();
        request.expires_at = Instant::now();
        assert!(dispatch_input_request(&request, &status, || panic!("expired input ran")).is_err());
    }

    #[test]
    fn desktop_capture_exit_revokes_input_and_drops_observations() {
        let status = Arc::new(Mutex::new(active_status()));
        let observed = Arc::new(Mutex::new(VecDeque::from([ObservedFrame {
            frame: frame(1),
            observed_at: Instant::now(),
        }])));
        {
            let _lease = ControlLease {
                status: status.clone(),
                observed: observed.clone(),
            };
        }
        assert!(!status.lock().unwrap().desktop_control_enabled);
        assert!(observed.lock().unwrap().is_empty());
    }
}
