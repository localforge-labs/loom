//! Runs only under a private dbus-run-session, never on the user's desktop bus.
use super::*;
use ashpd::zbus::{
    self,
    message::Header,
    wire::{ObjectPath, OwnedVariant, Variant},
};
use std::sync::atomic::{AtomicU32, Ordering};

#[derive(Clone, Default)]
struct State {
    next: Arc<AtomicU32>,
    grants: Arc<AtomicU32>,
    open: Arc<Mutex<std::collections::HashSet<String>>>,
    events: Arc<Mutex<Vec<String>>>,
}

fn sender(header: &Header<'_>) -> String {
    header
        .sender()
        .unwrap()
        .as_str()
        .trim_start_matches(':')
        .replace('.', "_")
}

async fn respond(
    connection: &zbus::Connection,
    header: &Header<'_>,
    options: &HashMap<String, OwnedVariant>,
    results: HashMap<String, OwnedVariant>,
) -> ObjectPath<'static> {
    let token = options["handle_token"].downcast_ref::<&str>().unwrap();
    let path = ObjectPath::try_from(format!(
        "/org/freedesktop/portal/desktop/request/{}/{token}",
        sender(header)
    ))
    .unwrap();
    connection
        .emit_signal(
            None::<&str>,
            path.as_str(),
            "org.freedesktop.portal.Request",
            "Response",
            &(0u32, results),
        )
        .await
        .unwrap();
    path
}

struct MockSession {
    state: State,
    path: String,
}
#[zbus::interface(name = "org.freedesktop.portal.Session", crate = "ashpd::zbus")]
impl MockSession {
    fn close(&self) {
        self.state.open.lock().unwrap().remove(&self.path);
        self.state
            .events
            .lock()
            .unwrap()
            .push(format!("close:{}", self.path));
    }
}

struct Desktop(State);
#[zbus::interface(name = "org.freedesktop.portal.RemoteDesktop", crate = "ashpd::zbus")]
impl Desktop {
    #[zbus(property)]
    fn version(&self) -> u32 {
        2
    }

    async fn create_session(
        &self,
        options: HashMap<String, OwnedVariant>,
        #[zbus(header)] header: Header<'_>,
        #[zbus(connection)] connection: &zbus::Connection,
    ) -> ObjectPath<'static> {
        self.0.next.fetch_add(1, Ordering::SeqCst);
        let token = options["session_handle_token"]
            .downcast_ref::<&str>()
            .unwrap();
        let session = format!(
            "/org/freedesktop/portal/desktop/session/{}/{token}",
            sender(&header)
        );
        connection
            .object_server()
            .at(
                session.clone(),
                MockSession {
                    state: self.0.clone(),
                    path: session.clone(),
                },
            )
            .await
            .unwrap();
        self.0.open.lock().unwrap().insert(session.clone());
        let results = HashMap::from([(
            "session_handle".into(),
            Variant::new(session.as_str()).try_into_owned().unwrap(),
        )]);
        respond(connection, &header, &options, results).await
    }

    async fn select_devices(
        &self,
        session: ObjectPath<'_>,
        options: HashMap<String, OwnedVariant>,
        #[zbus(header)] header: Header<'_>,
        #[zbus(connection)] connection: &zbus::Connection,
    ) -> ObjectPath<'static> {
        assert!(self.0.open.lock().unwrap().contains(session.as_str()));
        assert_eq!(options["types"].downcast_ref::<u32>().unwrap(), 3);
        assert_eq!(options["persist_mode"].downcast_ref::<u32>().unwrap(), 1);
        respond(connection, &header, &options, HashMap::new()).await
    }

    async fn start(
        &self,
        session: ObjectPath<'_>,
        _parent: String,
        options: HashMap<String, OwnedVariant>,
        #[zbus(header)] header: Header<'_>,
        #[zbus(connection)] connection: &zbus::Connection,
    ) -> ObjectPath<'static> {
        self.0
            .events
            .lock()
            .unwrap()
            .push(format!("start:{session}"));
        let properties = HashMap::from([
            (
                "size".to_string(),
                Variant::new((1920i32, 1080i32)).try_into_owned().unwrap(),
            ),
            (
                "position".to_string(),
                Variant::new((1920i32, 0i32)).try_into_owned().unwrap(),
            ),
        ]);
        let streams = Variant::new(vec![(42u32, properties)])
            .try_into_owned()
            .unwrap();
        let results = HashMap::from([
            (
                "devices".into(),
                OwnedVariant::from(self.0.grants.load(Ordering::SeqCst)),
            ),
            ("streams".into(), streams),
        ]);
        respond(connection, &header, &options, results).await
    }

    fn notify_pointer_motion_absolute(
        &self,
        session: ObjectPath<'_>,
        _options: HashMap<String, OwnedVariant>,
        stream: u32,
        x: f64,
        y: f64,
    ) -> zbus::fdo::Result<()> {
        self.assert_open(&session)?;
        self.0
            .events
            .lock()
            .unwrap()
            .push(format!("move:{stream}:{x}:{y}"));
        Ok(())
    }
    fn notify_pointer_button(
        &self,
        session: ObjectPath<'_>,
        _options: HashMap<String, OwnedVariant>,
        button: i32,
        state: u32,
    ) -> zbus::fdo::Result<()> {
        self.assert_open(&session)?;
        self.0
            .events
            .lock()
            .unwrap()
            .push(format!("button:{button}:{state}"));
        Ok(())
    }
    fn notify_keyboard_keysym(
        &self,
        session: ObjectPath<'_>,
        _options: HashMap<String, OwnedVariant>,
        key: i32,
        state: u32,
    ) -> zbus::fdo::Result<()> {
        self.assert_open(&session)?;
        self.0
            .events
            .lock()
            .unwrap()
            .push(format!("key:{key}:{state}"));
        Ok(())
    }
    fn notify_pointer_axis_discrete(
        &self,
        session: ObjectPath<'_>,
        _options: HashMap<String, OwnedVariant>,
        axis: u32,
        steps: i32,
    ) -> zbus::fdo::Result<()> {
        self.assert_open(&session)?;
        self.0
            .events
            .lock()
            .unwrap()
            .push(format!("scroll:{axis}:{steps}"));
        Ok(())
    }
}
impl Desktop {
    fn assert_open(&self, session: &ObjectPath<'_>) -> zbus::fdo::Result<()> {
        if self.0.open.lock().unwrap().contains(session.as_str()) {
            Ok(())
        } else {
            Err(zbus::fdo::Error::Failed("Session closed".into()))
        }
    }
}

struct Capture(State);
#[zbus::interface(name = "org.freedesktop.portal.ScreenCast", crate = "ashpd::zbus")]
impl Capture {
    #[zbus(property)]
    fn version(&self) -> u32 {
        5
    }

    async fn select_sources(
        &self,
        session: ObjectPath<'_>,
        options: HashMap<String, OwnedVariant>,
        #[zbus(header)] header: Header<'_>,
        #[zbus(connection)] connection: &zbus::Connection,
    ) -> ObjectPath<'static> {
        assert!(self.0.open.lock().unwrap().contains(session.as_str()));
        assert_eq!(options["types"].downcast_ref::<u32>().unwrap(), 1);
        assert!(!options.contains_key("persist_mode"));
        respond(connection, &header, &options, HashMap::new()).await
    }
    fn open_pipe_wire_remote(
        &self,
        session: ObjectPath<'_>,
        _options: HashMap<String, OwnedVariant>,
    ) -> zbus::wire::OwnedFd {
        assert!(self.0.open.lock().unwrap().contains(session.as_str()));
        let (remote, _other) = std::os::unix::net::UnixStream::pair().unwrap();
        zbus::wire::OwnedFd::from(std::os::fd::OwnedFd::from(remote))
    }
}

#[test]
#[ignore = "Run with CREWBOT_TEST_PRIVATE_BUS=1 dbus-run-session -- cargo test desktop_portal_lifecycle -- --ignored"]
fn desktop_portal_lifecycle() {
    assert_eq!(
        std::env::var("CREWBOT_TEST_PRIVATE_BUS").as_deref(),
        Ok("1"),
        "A private test bus is required"
    );
    let state = State::default();
    state.grants.store(3, Ordering::SeqCst);
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .unwrap();
    let _server = runtime.block_on(async {
        zbus::connection::Builder::session()
            .name("org.freedesktop.portal.Desktop")
            .serve_at("/org/freedesktop/portal/desktop", Desktop(state.clone()))
            .serve_at("/org/freedesktop/portal/desktop", Capture(state.clone()))
            .build()
            .await
            .unwrap()
    });
    let (_stop, stop) = mpsc::channel();
    for _ in 0..2 {
        let connection = open_session(&stop, true).unwrap();
        let input = connection.input.as_ref().unwrap();
        let status = Mutex::new(ScreenSessionStatus {
            id: "test".into(),
            conversation_id: None,
            agent_ids: vec![],
            state: "active".into(),
            frame_sequence: 1,
            last_frame_at_ms: Some(now_ms()),
            error: None,
            started_at_ms: now_ms(),
            desktop_control_enabled: true,
            capture_bounds: None,
        });
        let (reply, _) = mpsc::sync_channel(1);
        let mut request = ControlRequest {
            action: ScreenControlAction::Click {
                x: 640,
                y: 360,
                button: "left".into(),
                count: 2,
            },
            observed: ScreenFrame {
                sequence: 1,
                captured_at_ms: now_ms(),
                width: 1280,
                height: 720,
                data_url: String::new(),
                pixels: Arc::new(RgbImage::new(1280, 720)),
            },
            expires_at: Instant::now() + Duration::from_secs(10),
            before_sequence: 1,
            reply,
        };
        let cursor_position = Mutex::new(None);
        // Portal input is usable even when the compositor provides no cursor
        // metadata, so tracking starts without an observed pointer position.
        let mut expected_pointer = None;
        input
            .execute(&request, &status, &cursor_position, &mut expected_pointer)
            .unwrap();
        request.action = ScreenControlAction::Type {
            text: "Hi₹\n".into(),
        };
        input
            .execute(&request, &status, &cursor_position, &mut expected_pointer)
            .unwrap();
        request.action = ScreenControlAction::Key {
            key: "a".into(),
            modifiers: vec!["ctrl".into()],
        };
        input
            .execute(&request, &status, &cursor_position, &mut expected_pointer)
            .unwrap();
        request.action = ScreenControlAction::Scroll {
            x: 400,
            y: 400,
            direction: "up".into(),
            amount: 3,
        };
        input
            .execute(&request, &status, &cursor_position, &mut expected_pointer)
            .unwrap();
        connection
            .runtime
            .block_on(close_portal_session(&connection.session))
            .unwrap();
        request.action = ScreenControlAction::Move { x: 400, y: 400 };
        assert!(input
            .execute(&request, &status, &cursor_position, &mut expected_pointer)
            .is_err());
        assert!(state.open.lock().unwrap().is_empty());
    }
    state.grants.store(0, Ordering::SeqCst);
    let denied = open_session(&stop, true).unwrap();
    assert!(denied.input.is_none());
    denied
        .runtime
        .block_on(close_portal_session(&denied.session))
        .unwrap();
    assert_eq!(state.next.load(Ordering::SeqCst), 3);
    let events = state.events.lock().unwrap();
    assert_eq!(
        events
            .iter()
            .filter(|event| event.starts_with("start:"))
            .count(),
        3
    );
    assert_eq!(
        events
            .iter()
            .filter(|event| event.starts_with("close:"))
            .count(),
        3
    );
    assert!(events.iter().any(|event| event == "move:42:960:540"));
    assert!(events.iter().any(|event| event == "key:16785593:1"));
    assert!(events.iter().any(|event| event == "scroll:0:-3"));
}
