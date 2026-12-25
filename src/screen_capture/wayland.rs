//! The compositor's normal desktop pointer and keyboard, bound to the same
//! portal session and stream as capture. No separate Enigo/libei permission
//! session is created, and Close revokes capture and input together.

use super::*;
use ashpd::desktop::{
    remote_desktop::{DeviceType, KeyState, RemoteDesktop, SelectDevicesOptions},
    screencast::{CursorMode, Screencast, SelectSourcesOptions, SourceType, Stream},
    PersistMode, Session,
};
use std::sync::OnceLock;

// Keep only the portal's transient, application-scoped token in memory. The
// portal can restore control for another screen session while CrewBot is open;
// nothing is written to disk and the OS still owns the consent decision.
static REMOTE_DESKTOP_RESTORE_TOKEN: OnceLock<Mutex<Option<String>>> = OnceLock::new();

fn cached_remote_desktop_restore_token() -> Option<String> {
    REMOTE_DESKTOP_RESTORE_TOKEN
        .get_or_init(|| Mutex::new(None))
        .lock()
        .ok()
        .and_then(|token| token.clone())
}

fn remember_remote_desktop_restore_token(token: Option<&str>, was_restored: bool) {
    let Ok(mut cached) = REMOTE_DESKTOP_RESTORE_TOKEN
        .get_or_init(|| Mutex::new(None))
        .lock()
    else {
        return;
    };
    if let Some(token) = token.filter(|token| !token.is_empty()) {
        *cached = Some(token.to_string());
    } else if was_restored {
        // Restore tokens are single-use. Do not send an expired token again.
        *cached = None;
    }
}

#[cfg(test)]
mod mock_portal;

pub(super) enum PortalSession {
    Capture(Arc<Session<Screencast>>),
    Desktop(Arc<Session<RemoteDesktop>>),
}

impl PortalSession {
    pub(super) async fn close(&self) -> Result<(), ashpd::Error> {
        match self {
            Self::Capture(session) => session.close().await,
            Self::Desktop(session) => session.close().await,
        }
    }
}

pub(super) struct PortalConnection {
    pub runtime: Arc<tokio::runtime::Runtime>,
    pub session: PortalSession,
    pub remote: std::os::fd::OwnedFd,
    pub stream: Stream,
    pub input: Option<PortalInput>,
}

pub(super) fn open_session(
    stop: &mpsc::Receiver<()>,
    control: bool,
) -> Result<PortalConnection, String> {
    let runtime = Arc::new(
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|error| format!("Could not initialize the desktop portal: {error}"))?,
    );
    let runtime_for_input = runtime.clone();
    let (session, remote, stream, input) = runtime.block_on(async {
        let capture = Screencast::new()
            .await
            .map_err(|error| format!("The screen portal is unavailable: {error}"))?;
        if control {
            let desktop =
                Arc::new(RemoteDesktop::new().await.map_err(|error| {
                    format!("The desktop-input portal is unavailable: {error}")
                })?);
            let session = Arc::new(
                desktop
                    .create_session(Default::default())
                    .await
                    .map_err(|error| format!("Could not create a desktop session: {error}"))?,
            );
            let restore_token = cached_remote_desktop_restore_token();
            let selected = async {
                await_portal_operation(
                    stop,
                    desktop.select_devices(
                        &session,
                        SelectDevicesOptions::default()
                            .set_devices(DeviceType::POINTER | DeviceType::KEYBOARD)
                            .set_persist_mode(PersistMode::Application)
                            .set_restore_token(restore_token.as_deref()),
                    ),
                    "Could not request desktop input",
                )
                .await?;
                // RemoteDesktop owns persistence for a combined session.
                await_portal_operation(
                    stop,
                    capture.select_sources(
                        &session,
                        SelectSourcesOptions::default()
                            .set_sources(SourceType::MONITOR)
                            .set_multiple(false)
                            // Keep the compositor's real pointer visible and
                            // receive its position as PipeWire metadata so
                            // CrewBot can yield when a person takes control.
                            .set_cursor_mode(CursorMode::METADATA),
                    ),
                    "Could not select a screen",
                )
                .await?;
                let started = await_portal_operation(
                    stop,
                    desktop.start(&session, None, Default::default()),
                    "Desktop sharing was not approved",
                )
                .await;
                let started = match started {
                    Ok(started) => started,
                    Err(error) => {
                        if restore_token.is_some() {
                            remember_remote_desktop_restore_token(None, true);
                        }
                        return Err(error);
                    }
                };
                let response = match started.response() {
                    Ok(response) => response,
                    Err(error) => {
                        if restore_token.is_some() {
                            remember_remote_desktop_restore_token(None, true);
                        }
                        return Err(format!("Desktop sharing was dismissed: {error}"));
                    }
                };
                let input_granted = response
                    .devices()
                    .contains(DeviceType::POINTER | DeviceType::KEYBOARD);
                remember_remote_desktop_restore_token(
                    input_granted.then(|| response.restore_token()).flatten(),
                    restore_token.is_some(),
                );
                let stream = response
                    .streams()
                    .first()
                    .cloned()
                    .ok_or("No screen was selected.")?;
                let input = if input_granted {
                    stream
                        .size()
                        .filter(|(w, h)| *w > 0 && *h > 0)
                        .map(|size| PortalInput {
                            runtime: runtime_for_input,
                            desktop: desktop.clone(),
                            session: session.clone(),
                            stream_id: stream.pipe_wire_node_id(),
                            logical_size: size,
                        })
                } else {
                    None
                };
                let remote = await_portal_operation(
                    stop,
                    capture.open_pipe_wire_remote(&session, Default::default()),
                    "Could not connect to the screen stream",
                )
                .await?;
                Ok::<_, String>((remote, stream, input))
            }
            .await;
            let session = PortalSession::Desktop(session);
            match selected {
                Ok((remote, stream, input)) => Ok((session, remote, stream, input)),
                Err(error) => close_after_failure(&session, &error).await,
            }
        } else {
            let session = Arc::new(
                capture
                    .create_session(Default::default())
                    .await
                    .map_err(|error| format!("Could not create a screen session: {error}"))?,
            );
            let selected = async {
                await_portal_operation(
                    stop,
                    capture.select_sources(
                        &session,
                        SelectSourcesOptions::default()
                            .set_sources(SourceType::MONITOR | SourceType::WINDOW)
                            .set_multiple(false)
                            .set_cursor_mode(CursorMode::EMBEDDED)
                            .set_persist_mode(PersistMode::DoNot),
                    ),
                    "Could not select a screen",
                )
                .await?;
                let response = await_portal_operation(
                    stop,
                    capture.start(&session, None, Default::default()),
                    "Screen sharing was not approved",
                )
                .await?
                .response()
                .map_err(|error| format!("The screen chooser was dismissed: {error}"))?;
                let stream = response
                    .streams()
                    .first()
                    .cloned()
                    .ok_or("No screen was selected.")?;
                let remote = await_portal_operation(
                    stop,
                    capture.open_pipe_wire_remote(&session, Default::default()),
                    "Could not connect to the screen stream",
                )
                .await?;
                Ok::<_, String>((remote, stream))
            }
            .await;
            let session = PortalSession::Capture(session);
            match selected {
                Ok((remote, stream)) => Ok((session, remote, stream, None)),
                Err(error) => close_after_failure(&session, &error).await,
            }
        }
    })?;
    Ok(PortalConnection {
        runtime,
        session,
        remote,
        stream,
        input,
    })
}

async fn close_after_failure<T>(session: &PortalSession, error: &str) -> Result<T, String> {
    match close_portal_session(session).await {
        Ok(()) => Err(error.into()),
        Err(close_error) => Err(format!(
            "{error}; desktop cleanup was not confirmed: {close_error}"
        )),
    }
}

pub(super) struct PortalInput {
    runtime: Arc<tokio::runtime::Runtime>,
    desktop: Arc<RemoteDesktop>,
    session: Arc<Session<RemoteDesktop>>,
    stream_id: u32,
    logical_size: (i32, i32),
}

#[derive(Clone, Copy, PartialEq)]
enum HeldInput {
    Key(i32),
    Button(i32),
}

impl PortalInput {
    pub(super) fn execute(
        &self,
        request: &ControlRequest,
        status: &Mutex<ScreenSessionStatus>,
        cursor_position: &Mutex<Option<(i32, i32)>>,
        expected_pointer: &mut Option<(i32, i32)>,
    ) -> Result<String, String> {
        self.runtime.block_on(async {
            let mut held = Vec::new();
            let result = tokio::time::timeout(
                Duration::from_secs(20),
                self.execute_async(
                    request,
                    status,
                    &mut held,
                    cursor_position,
                    expected_pointer,
                ),
            )
            .await
            .map_err(|_| "Desktop input timed out; inspect the screen before retrying.".to_string())
            .and_then(|result| result);
            // Release even after cancellation, a partial key chord, a failed
            // drag, or an expired session. Never leave a synthetic key down.
            let mut release_error = None;
            for input in held.into_iter().rev() {
                if let Err(error) = self.notify(input, KeyState::Released).await {
                    release_error = Some(error);
                }
            }
            if result.is_ok() {
                if let Some(error) = release_error {
                    return Err(error);
                }
            }
            result
        })
    }

    async fn notify(&self, input: HeldInput, state: KeyState) -> Result<(), String> {
        let operation = async {
            match input {
                HeldInput::Key(key) => {
                    self.desktop
                        .notify_keyboard_keysym(&self.session, key, state, Default::default())
                        .await
                }
                HeldInput::Button(button) => {
                    self.desktop
                        .notify_pointer_button(&self.session, button, state, Default::default())
                        .await
                }
            }
        };
        tokio::time::timeout(Duration::from_secs(2), operation)
            .await
            .map_err(|_| "The desktop did not acknowledge input in time.".to_string())?
            .map_err(|error| format!("Desktop input failed: {error}"))
    }

    async fn press(&self, input: HeldInput, held: &mut Vec<HeldInput>) -> Result<(), String> {
        held.push(input);
        self.notify(input, KeyState::Pressed).await
    }

    async fn release(&self, input: HeldInput, held: &mut Vec<HeldInput>) -> Result<(), String> {
        self.notify(input, KeyState::Released).await?;
        if let Some(index) = held.iter().rposition(|item| *item == input) {
            held.remove(index);
        }
        Ok(())
    }

    async fn tap(&self, input: HeldInput, held: &mut Vec<HeldInput>) -> Result<(), String> {
        self.press(input, held).await?;
        tokio::time::sleep(Duration::from_millis(8)).await;
        self.release(input, held).await
    }

    async fn move_to(&self, x: f64, y: f64, width: u32, height: u32) -> Result<(), String> {
        let (x, y) = stream_point(x, y, width, height, self.logical_size);
        tokio::time::timeout(
            Duration::from_secs(2),
            self.desktop.notify_pointer_motion_absolute(
                &self.session,
                self.stream_id,
                x,
                y,
                Default::default(),
            ),
        )
        .await
        .map_err(|_| "The desktop did not acknowledge pointer movement.".to_string())?
        .map_err(|error| format!("Could not move the desktop pointer: {error}"))
    }

    async fn execute_async(
        &self,
        request: &ControlRequest,
        status: &Mutex<ScreenSessionStatus>,
        held: &mut Vec<HeldInput>,
        cursor_position: &Mutex<Option<(i32, i32)>>,
        expected_pointer: &mut Option<(i32, i32)>,
    ) -> Result<String, String> {
        let check_active = || {
            let state = status.lock().unwrap();
            if state.state != "active"
                || !state.desktop_control_enabled
                || Instant::now() >= request.expires_at
            {
                Err(
                    "Desktop control ended before the action finished; inspect its partial result."
                        .to_string(),
                )
            } else {
                Ok(())
            }
        };
        let (width, height) = (request.observed.width, request.observed.height);
        check_active()?;
        check_portal_pointer(cursor_position, expected_pointer)?;
        match &request.action {
            ScreenControlAction::Click {
                x,
                y,
                button,
                count,
            } => {
                self.move_to_and_track(
                    *x as f64,
                    *y as f64,
                    width,
                    height,
                    cursor_position,
                    expected_pointer,
                )
                .await?;
                tokio::time::sleep(Duration::from_millis(50)).await;
                let button = HeldInput::Button(match button.as_str() {
                    "right" => 0x111,
                    "middle" => 0x112,
                    _ => 0x110,
                });
                for index in 0..*count {
                    check_active()?;
                    check_portal_pointer(cursor_position, expected_pointer)?;
                    if index > 0 {
                        tokio::time::sleep(Duration::from_millis(90)).await;
                    }
                    self.tap(button, held).await?;
                }
                Ok(format!(
                    "Dispatched {count} click(s) at frame position ({x}, {y})."
                ))
            }
            ScreenControlAction::Move { x, y } => {
                self.move_to_and_track(
                    *x as f64,
                    *y as f64,
                    width,
                    height,
                    cursor_position,
                    expected_pointer,
                )
                .await?;
                Ok("Moved the desktop pointer.".into())
            }
            ScreenControlAction::Drag { x, y, to_x, to_y } => {
                self.move_to_and_track(
                    *x as f64,
                    *y as f64,
                    width,
                    height,
                    cursor_position,
                    expected_pointer,
                )
                .await?;
                check_portal_pointer(cursor_position, expected_pointer)?;
                self.press(HeldInput::Button(0x110), held).await?;
                for step in 1..=20 {
                    check_active()?;
                    check_portal_pointer(cursor_position, expected_pointer)?;
                    let fraction = step as f64 / 20.0;
                    self.move_to_and_track(
                        *x as f64 + (*to_x as f64 - *x as f64) * fraction,
                        *y as f64 + (*to_y as f64 - *y as f64) * fraction,
                        width,
                        height,
                        cursor_position,
                        expected_pointer,
                    )
                    .await?;
                    tokio::time::sleep(Duration::from_millis(12)).await;
                }
                self.release(HeldInput::Button(0x110), held).await?;
                Ok("Dispatched a pointer drag.".into())
            }
            ScreenControlAction::Type { text } => {
                for character in text.chars() {
                    check_active()?;
                    check_portal_pointer(cursor_position, expected_pointer)?;
                    self.tap(HeldInput::Key(character_keysym(character)), held)
                        .await?;
                }
                Ok("Dispatched the requested text to the focused application.".into())
            }
            ScreenControlAction::Key { key, modifiers } => {
                for modifier in modifiers {
                    check_active()?;
                    check_portal_pointer(cursor_position, expected_pointer)?;
                    let symbol = match modifier.as_str() {
                        "shift" => 0xffe1,
                        "ctrl" => 0xffe3,
                        "alt" => 0xffe9,
                        "meta" => 0xffeb,
                        _ => return Err("Unsupported key modifier.".into()),
                    };
                    self.press(HeldInput::Key(symbol), held).await?;
                }
                check_active()?;
                check_portal_pointer(cursor_position, expected_pointer)?;
                let key = named_keysym(key).ok_or("Unsupported key.")?;
                self.tap(HeldInput::Key(key), held).await?;
                Ok("Dispatched the requested key shortcut.".into())
            }
            ScreenControlAction::Scroll {
                x,
                y,
                direction,
                amount,
            } => {
                self.move_to_and_track(
                    *x as f64,
                    *y as f64,
                    width,
                    height,
                    cursor_position,
                    expected_pointer,
                )
                .await?;
                check_portal_pointer(cursor_position, expected_pointer)?;
                let axis = if matches!(direction.as_str(), "left" | "right") {
                    ashpd::desktop::remote_desktop::Axis::Horizontal
                } else {
                    ashpd::desktop::remote_desktop::Axis::Vertical
                };
                let steps = if matches!(direction.as_str(), "up" | "left") {
                    -*amount
                } else {
                    *amount
                };
                tokio::time::timeout(
                    Duration::from_secs(2),
                    self.desktop.notify_pointer_axis_discrete(
                        &self.session,
                        axis,
                        steps,
                        Default::default(),
                    ),
                )
                .await
                .map_err(|_| "The desktop did not acknowledge scrolling.".to_string())?
                .map_err(|error| format!("Desktop scrolling failed: {error}"))?;
                Ok("Dispatched scrolling at the requested position.".into())
            }
        }
    }

    async fn move_to_and_track(
        &self,
        x: f64,
        y: f64,
        width: u32,
        height: u32,
        cursor_position: &Mutex<Option<(i32, i32)>>,
        expected_pointer: &mut Option<(i32, i32)>,
    ) -> Result<(), String> {
        let target = stream_point(x, y, width, height, self.logical_size);
        let target = (target.0.round() as i32, target.1.round() as i32);
        let previous = *cursor_position.lock().unwrap();
        self.move_to(x, y, width, height).await?;
        if previous.is_none() && cursor_position.lock().unwrap().is_none() {
            *expected_pointer = None;
            return Ok(());
        }
        let deadline = Instant::now() + Duration::from_millis(900);
        loop {
            if let Some(position) = *cursor_position.lock().unwrap() {
                if super::pointer_is_near(position, target) {
                    *expected_pointer = Some(position);
                    return Ok(());
                }
                if previous
                    .is_some_and(|previous| !pointer_is_on_segment(position, previous, target))
                {
                    return Err(user_pointer_moved());
                }
            }
            if Instant::now() >= deadline {
                // The portal accepted the pointer event, but did not publish
                // position metadata. Keep control working with the real OS
                // pointer and disable takeover detection until metadata returns.
                *expected_pointer = None;
                return Ok(());
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }
}

fn check_portal_pointer(
    cursor_position: &Mutex<Option<(i32, i32)>>,
    expected: &mut Option<(i32, i32)>,
) -> Result<(), String> {
    match *cursor_position.lock().unwrap() {
        Some(position)
            if expected.is_some_and(|expected| !super::pointer_is_near(position, expected)) =>
        {
            Err(user_pointer_moved())
        }
        Some(position) => {
            *expected = Some(position);
            Ok(())
        }
        // Some GNOME/Wayland sessions grant input but never publish cursor
        // metadata. The RemoteDesktop portal event still moves the visible
        // system pointer, so metadata absence is not an input failure.
        None => {
            *expected = None;
            Ok(())
        }
    }
}

fn user_pointer_moved() -> String {
    "Desktop control paused because you moved the system pointer. Re-enable desktop control to continue.".into()
}

fn pointer_is_on_segment(point: (i32, i32), start: (i32, i32), end: (i32, i32)) -> bool {
    const TOLERANCE: f64 = 28.0;
    let (px, py) = (point.0 as f64, point.1 as f64);
    let (sx, sy) = (start.0 as f64, start.1 as f64);
    let (dx, dy) = ((end.0 - start.0) as f64, (end.1 - start.1) as f64);
    let length_squared = dx * dx + dy * dy;
    let fraction = if length_squared == 0.0 {
        0.0
    } else {
        (((px - sx) * dx + (py - sy) * dy) / length_squared).clamp(0.0, 1.0)
    };
    let nearest = (sx + dx * fraction, sy + dy * fraction);
    (px - nearest.0).hypot(py - nearest.1) <= TOLERANCE
}

fn stream_point(x: f64, y: f64, width: u32, height: u32, logical_size: (i32, i32)) -> (f64, f64) {
    // Portal coordinates are relative to this stream in compositor logical
    // units. Never add a monitor offset or use physical display pixels.
    (
        x / width as f64 * logical_size.0 as f64,
        y / height as f64 * logical_size.1 as f64,
    )
}

// Values from xkbcommon-keysyms.h; Unicode keysyms use the XKB Unicode range.
fn character_keysym(character: char) -> i32 {
    match character {
        '\n' | '\r' => 0xff0d,
        '\t' => 0xff09,
        value if value as u32 <= 0xff => value as i32,
        value => (0x0100_0000 | value as u32) as i32,
    }
}

fn named_keysym(key: &str) -> Option<i32> {
    let normalized = key.to_ascii_lowercase();
    Some(match normalized.as_str() {
        "enter" | "return" => 0xff0d,
        "tab" => 0xff09,
        "escape" | "esc" => 0xff1b,
        "backspace" => 0xff08,
        "delete" => 0xffff,
        "space" => 0x20,
        "left" => 0xff51,
        "up" => 0xff52,
        "right" => 0xff53,
        "down" => 0xff54,
        "home" => 0xff50,
        "end" => 0xff57,
        "pageup" => 0xff55,
        "pagedown" => 0xff56,
        value if value.starts_with('f') && value.len() > 1 => {
            let number = value[1..].parse::<i32>().ok()?;
            if !(1..=12).contains(&number) {
                return None;
            }
            0xffbd + number
        }
        _ if key.chars().count() == 1 => character_keysym(key.chars().next()?),
        _ => return None,
    })
}

#[cfg(test)]
mod desktop_tests {
    use super::*;

    #[test]
    fn desktop_pointer_maps_frame_to_stream_logical_units() {
        assert_eq!(
            stream_point(640.0, 360.0, 1280, 720, (1920, 1080)),
            (960.0, 540.0)
        );
        assert_eq!(
            stream_point(640.0, 360.0, 1280, 720, (1280, 720)),
            (640.0, 360.0)
        );
        assert_eq!(stream_point(0.0, 0.0, 1280, 720, (1920, 1080)), (0.0, 0.0));
    }

    #[test]
    fn desktop_keys_cover_shortcuts_unicode_and_multiline_text() {
        assert_eq!(named_keysym("F4"), Some(0xffc1));
        assert_eq!(named_keysym("F12"), Some(0xffc9));
        assert_eq!(named_keysym("F13"), None);
        assert_eq!(named_keysym("A"), Some(65));
        assert_eq!(character_keysym('é'), 0xe9);
        assert_eq!(character_keysym('₹'), 0x010020b9);
        assert_eq!(character_keysym('\n'), 0xff0d);
        assert_eq!(character_keysym('\t'), 0xff09);
    }
}
