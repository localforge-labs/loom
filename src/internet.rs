use futures_util::StreamExt;
use reqwest::{header, redirect::Policy, Client, Response, Url};
use serde_json::{json, Value};
use std::{
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr},
    time::Duration,
};
use tokio::net::lookup_host;

pub const INTERNET_ACCESS_SKILL_ID: &str = "internet-access";
pub const WEB_SEARCH_TOOL: &str = "crewbot_web_search";
pub const OPEN_WEBPAGE_TOOL: &str = "crewbot_open_webpage";

const SEARCH_ENDPOINT: &str = "https://html.duckduckgo.com/html/";
const MAX_REDIRECTS: usize = 3;
const MAX_RESPONSE_BYTES: usize = 1_000_000;
const MAX_PAGE_TEXT_CHARS: usize = 16_000;
const MAX_SEARCH_RESULTS: usize = 8;
const MAX_QUERY_CHARS: usize = 400;

pub fn is_tool(name: &str) -> bool {
    matches!(name, WEB_SEARCH_TOOL | OPEN_WEBPAGE_TOOL)
}

pub fn tool_description(name: &str) -> Option<&'static str> {
    match name {
        WEB_SEARCH_TOOL => Some("Search the public web and return a short list of result titles, URLs, and snippets. The search query is sent to DuckDuckGo."),
        OPEN_WEBPAGE_TOOL => Some("Read text from a public HTTP or HTTPS webpage. CrewBot sends a GET request without cookies or credentials and returns extracted page text."),
        _ => None,
    }
}

pub fn tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "type": "function",
            "function": {
                "name": WEB_SEARCH_TOOL,
                "description": tool_description(WEB_SEARCH_TOOL),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": { "type": "string", "description": "A concise search query. It will be sent to DuckDuckGo." },
                        "max_results": { "type": "integer", "minimum": 1, "maximum": MAX_SEARCH_RESULTS, "description": "Number of results to return; defaults to 5." }
                    },
                    "required": ["query"],
                    "additionalProperties": false
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": OPEN_WEBPAGE_TOOL,
                "description": tool_description(OPEN_WEBPAGE_TOOL),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "url": { "type": "string", "description": "The public HTTP or HTTPS page to read." }
                    },
                    "required": ["url"],
                    "additionalProperties": false
                }
            }
        }),
    ]
}

pub async fn execute(name: &str, arguments: &Value) -> Result<Value, String> {
    match name {
        WEB_SEARCH_TOOL => web_search(arguments).await,
        OPEN_WEBPAGE_TOOL => open_webpage(arguments).await,
        _ => Err("Unknown Internet access tool.".to_string()),
    }
}

async fn web_search(arguments: &Value) -> Result<Value, String> {
    let query = arguments
        .get("query")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|query| !query.is_empty())
        .ok_or_else(|| "A non-empty search query is required.".to_string())?;
    if query.chars().count() > MAX_QUERY_CHARS {
        return Err(format!(
            "Search queries must be {MAX_QUERY_CHARS} characters or fewer."
        ));
    }
    let result_limit = match arguments.get("max_results") {
        None => 5,
        Some(value) => value
            .as_u64()
            .filter(|limit| (1..=MAX_SEARCH_RESULTS as u64).contains(limit))
            .ok_or_else(|| format!("max_results must be between 1 and {MAX_SEARCH_RESULTS}."))?
            as usize,
    };

    let mut url =
        Url::parse(SEARCH_ENDPOINT).map_err(|_| "The search URL is invalid.".to_string())?;
    url.query_pairs_mut().append_pair("q", query);
    let (final_url, content_type, bytes) = fetch_public_url(url).await?;
    if !content_type.to_ascii_lowercase().contains("text/html") {
        return Err("The web search provider did not return an HTML results page.".to_string());
    }
    let html = String::from_utf8_lossy(&bytes);
    let results = parse_search_results(&html, &final_url, result_limit);
    if results.is_empty() {
        return Err(
            "The search page returned no readable results. Try a different query.".to_string(),
        );
    }
    Ok(json!({ "query": query, "results": results }))
}

fn parse_search_results(html: &str, base: &Url, result_limit: usize) -> Vec<Value> {
    let links = elements_with_class(html, "a", &["result__a", "result-link"]);
    let snippets = elements_with_class(html, "a", &["result__snippet", "result-snippet"]);
    let mut results = Vec::new();
    for (index, (attributes, inner)) in links.into_iter().enumerate() {
        let Some(href) = attribute(&attributes, "href") else {
            continue;
        };
        let Some(result_url) = search_result_url(&href, base) else {
            continue;
        };
        let title = html_to_text(&inner);
        if title.is_empty() {
            continue;
        }
        let snippet = snippets
            .get(index)
            .map(|(_, inner)| html_to_text(inner))
            .unwrap_or_default();
        results.push(json!({ "title": title, "url": result_url, "snippet": snippet }));
        if results.len() >= result_limit {
            break;
        }
    }
    results
}

async fn open_webpage(arguments: &Value) -> Result<Value, String> {
    let raw_url = arguments
        .get("url")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|url| !url.is_empty())
        .ok_or_else(|| "A webpage URL is required.".to_string())?;
    if raw_url.chars().count() > 2_048 {
        return Err("Webpage URLs must be 2,048 characters or fewer.".to_string());
    }
    let url = Url::parse(raw_url).map_err(|_| "Enter a complete HTTP or HTTPS URL.".to_string())?;
    let (final_url, content_type, bytes) = fetch_public_url(url).await?;
    let content_type = content_type.to_ascii_lowercase();
    if !(content_type.contains("text/html")
        || content_type.contains("text/plain")
        || content_type.contains("application/xhtml+xml"))
    {
        return Err("CrewBot can read HTML and plain-text pages, not this file type.".to_string());
    }
    let source = String::from_utf8_lossy(&bytes);
    let title = html_element_text(&source, "title").unwrap_or_default();
    let text =
        if content_type.contains("text/html") || content_type.contains("application/xhtml+xml") {
            html_to_text(&source)
        } else {
            source.split_whitespace().collect::<Vec<_>>().join(" ")
        };
    let text = truncate_chars(&text, MAX_PAGE_TEXT_CHARS);
    Ok(json!({ "url": final_url.as_str(), "title": title, "text": text }))
}

async fn fetch_public_url(mut current: Url) -> Result<(Url, String, Vec<u8>), String> {
    let request = async {
        for redirect_count in 0..=MAX_REDIRECTS {
            let client = public_client(&current).await?;
            let response = client
                .get(current.clone())
                .header(
                    header::ACCEPT,
                    "text/html, text/plain;q=0.9, application/xhtml+xml;q=0.8",
                )
                .send()
                .await
                .map_err(|error| format!("Could not reach that public webpage: {error}"))?;
            let status = response.status();
            if status.is_redirection() {
                if redirect_count == MAX_REDIRECTS {
                    return Err("The webpage redirected too many times.".to_string());
                }
                let location = response
                    .headers()
                    .get(header::LOCATION)
                    .and_then(|value| value.to_str().ok())
                    .ok_or_else(|| {
                        "The webpage returned a redirect without a destination.".to_string()
                    })?;
                let next = current.join(location).map_err(|_| {
                    "The webpage returned an invalid redirect destination.".to_string()
                })?;
                if current.scheme() == "https" && next.scheme() != "https" {
                    return Err(
                        "CrewBot blocked a redirect from HTTPS to an insecure page.".to_string()
                    );
                }
                current = next;
                continue;
            }
            if !status.is_success() {
                return Err(format!("The webpage returned HTTP {}.", status.as_u16()));
            }
            let content_type = response
                .headers()
                .get(header::CONTENT_TYPE)
                .and_then(|value| value.to_str().ok())
                .unwrap_or_default()
                .to_string();
            let bytes = response_bytes(response).await?;
            return Ok((current, content_type, bytes));
        }
        Err("The webpage could not be fetched.".to_string())
    };
    tokio::time::timeout(Duration::from_secs(20), request)
        .await
        .map_err(|_| "The webpage took too long to respond.".to_string())?
}

async fn public_client(url: &Url) -> Result<Client, String> {
    let scheme = url.scheme();
    if scheme != "http" && scheme != "https" {
        return Err("Only public HTTP and HTTPS webpages are available.".to_string());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Webpage URLs cannot contain a username or password.".to_string());
    }
    let port = url
        .port_or_known_default()
        .ok_or_else(|| "The webpage URL has no valid port.".to_string())?;
    let expected_port = if scheme == "https" { 443 } else { 80 };
    if port != expected_port {
        return Err(
            "For safety, CrewBot only reads web pages on the standard HTTP and HTTPS ports."
                .to_string(),
        );
    }
    let host = url
        .host_str()
        .ok_or_else(|| "The webpage URL has no host.".to_string())?;
    let unbracketed_host = host.trim_start_matches('[').trim_end_matches(']');
    let mut builder = Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(8))
        .no_proxy()
        .user_agent(concat!(
            "CrewBot/",
            env!("CARGO_PKG_VERSION"),
            " public web access"
        ));

    if let Ok(ip) = unbracketed_host.parse::<IpAddr>() {
        if !is_public_ip(ip) {
            return Err("CrewBot can only read public Internet addresses.".to_string());
        }
    } else {
        let addresses = lookup_host((unbracketed_host, port))
            .await
            .map_err(|_| "Could not resolve the public webpage host.".to_string())?
            .collect::<Vec<_>>();
        if addresses.is_empty() || addresses.iter().any(|address| !is_public_ip(address.ip())) {
            return Err("CrewBot blocked this host because it does not resolve only to public Internet addresses.".to_string());
        }
        let first = addresses
            .iter()
            .find(|address| address.is_ipv4())
            .unwrap_or(&addresses[0]);
        builder = builder.resolve(unbracketed_host, SocketAddr::new(first.ip(), port));
    }
    builder
        .build()
        .map_err(|_| "CrewBot could not prepare a safe web connection.".to_string())
}

async fn response_bytes(response: Response) -> Result<Vec<u8>, String> {
    if response
        .content_length()
        .is_some_and(|length| length > MAX_RESPONSE_BYTES as u64)
    {
        return Err("The webpage is larger than CrewBot's 1 MB read limit.".to_string());
    }
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| "The webpage response ended unexpectedly.".to_string())?;
        if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return Err("The webpage is larger than CrewBot's 1 MB read limit.".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn is_public_ip(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(ip) => is_public_ipv4(ip),
        IpAddr::V6(ip) => {
            if let Some(mapped) = ip.to_ipv4_mapped() {
                return is_public_ipv4(mapped);
            }
            let segments = ip.segments();
            let in_global_unicast_range = (segments[0] & 0xe000) == 0x2000;
            in_global_unicast_range && !ip.is_multicast() && !is_blocked_ipv6_range(ip)
        }
    }
}

fn is_public_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_unspecified()
        || ip.is_multicast()
        || a == 0
        || a >= 240
        || (a == 100 && (64..=127).contains(&b))
        || (a == 192 && b == 0 && c == 0)
        || (a == 192 && b == 0 && c == 2)
        || (a == 192 && b == 88 && c == 99)
        || (a == 198 && (b == 18 || b == 19))
        || (a == 198 && b == 51 && c == 100)
        || (a == 203 && b == 0 && c == 113))
}

fn is_blocked_ipv6_range(ip: Ipv6Addr) -> bool {
    let segments = ip.segments();
    (segments[0] == 0x2001 && matches!(segments[1], 0x0000 | 0x0002 | 0x0db8))
        || segments[0] == 0x2002
}

fn search_result_url(href: &str, base: &Url) -> Option<String> {
    let href = decode_entities(href.trim());
    let mut url = base.join(&href).ok()?;
    if url
        .host_str()
        .is_some_and(|host| host == "duckduckgo.com" || host.ends_with(".duckduckgo.com"))
    {
        if let Some(target) = url
            .query_pairs()
            .find_map(|(key, value)| (key == "uddg").then(|| value.into_owned()))
        {
            url = Url::parse(&target).ok()?;
        }
    }
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    url.set_fragment(None);
    Some(url.to_string())
}

fn elements_with_class(
    html: &str,
    tag_name: &str,
    expected_classes: &[&str],
) -> Vec<(String, String)> {
    let opening = format!("<{tag_name}");
    let closing = format!("</{tag_name}>");
    let mut elements = Vec::new();
    let mut cursor = 0;
    while let Some(relative_start) = find_ascii_case_insensitive(&html[cursor..], &opening) {
        let start = cursor + relative_start;
        let after_name = start + opening.len();
        if html
            .as_bytes()
            .get(after_name)
            .is_some_and(|byte| !byte.is_ascii_whitespace() && *byte != b'>' && *byte != b'/')
        {
            cursor = after_name;
            continue;
        }
        let Some(relative_end) = html[after_name..].find('>') else {
            break;
        };
        let open_end = after_name + relative_end;
        let attributes = html[after_name..open_end].to_string();
        let class_value = attribute(&attributes, "class").unwrap_or_default();
        if !class_value
            .split_ascii_whitespace()
            .any(|class| expected_classes.contains(&class))
        {
            cursor = open_end + 1;
            continue;
        }
        let Some(relative_close) = find_ascii_case_insensitive(&html[open_end + 1..], &closing)
        else {
            break;
        };
        let content_start = open_end + 1;
        let content_end = content_start + relative_close;
        elements.push((attributes, html[content_start..content_end].to_string()));
        cursor = content_end + closing.len();
    }
    elements
}

fn attribute(tag: &str, wanted: &str) -> Option<String> {
    let bytes = tag.as_bytes();
    let mut cursor = 0;
    while cursor < bytes.len() {
        while cursor < bytes.len() && (bytes[cursor].is_ascii_whitespace() || bytes[cursor] == b'/')
        {
            cursor += 1;
        }
        let key_start = cursor;
        while cursor < bytes.len() && !bytes[cursor].is_ascii_whitespace() && bytes[cursor] != b'='
        {
            cursor += 1;
        }
        if key_start == cursor {
            cursor += 1;
            continue;
        }
        let key = &tag[key_start..cursor];
        while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
            cursor += 1;
        }
        if bytes.get(cursor) != Some(&b'=') {
            continue;
        }
        cursor += 1;
        while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
            cursor += 1;
        }
        let value = if bytes
            .get(cursor)
            .is_some_and(|byte| *byte == b'\'' || *byte == b'"')
        {
            let quote = bytes[cursor];
            cursor += 1;
            let value_start = cursor;
            while cursor < bytes.len() && bytes[cursor] != quote {
                cursor += 1;
            }
            let value = tag[value_start..cursor].to_string();
            cursor = (cursor + 1).min(bytes.len());
            value
        } else {
            let value_start = cursor;
            while cursor < bytes.len() && !bytes[cursor].is_ascii_whitespace() {
                cursor += 1;
            }
            tag[value_start..cursor].to_string()
        };
        if key.eq_ignore_ascii_case(wanted) {
            return Some(decode_entities(&value));
        }
    }
    None
}

fn html_element_text(html: &str, tag_name: &str) -> Option<String> {
    let opening = format!("<{tag_name}");
    let closing = format!("</{tag_name}>");
    let start = find_ascii_case_insensitive(html, &opening)?;
    let open_end = html[start..].find('>')? + start + 1;
    let close_start = find_ascii_case_insensitive(&html[open_end..], &closing)? + open_end;
    Some(html_to_text(&html[open_end..close_start]))
}

fn html_to_text(html: &str) -> String {
    let mut raw_text = String::new();
    let mut cursor = 0;
    while cursor < html.len() {
        let Some(relative_tag) = html[cursor..].find('<') else {
            raw_text.push_str(&html[cursor..]);
            break;
        };
        let tag_start = cursor + relative_tag;
        raw_text.push_str(&html[cursor..tag_start]);
        if html[tag_start..].starts_with("<!--") {
            if let Some(end) = html[tag_start + 4..].find("-->") {
                cursor = tag_start + 4 + end + 3;
                continue;
            }
            break;
        }
        let Some(relative_end) = html[tag_start..].find('>') else {
            break;
        };
        let tag_end = tag_start + relative_end;
        let contents = html[tag_start + 1..tag_end]
            .trim_start_matches('/')
            .trim_start();
        let name = contents
            .split(|character: char| {
                character.is_ascii_whitespace() || character == '/' || character == '>'
            })
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase();
        if name == "script" || name == "style" || name == "noscript" {
            let close = format!("</{name}");
            if let Some(relative_close) = find_ascii_case_insensitive(&html[tag_end + 1..], &close)
            {
                let close_start = tag_end + 1 + relative_close;
                cursor = html[close_start..]
                    .find('>')
                    .map(|end| close_start + end + 1)
                    .unwrap_or(html.len());
                raw_text.push(' ');
                continue;
            }
            break;
        }
        if matches!(
            name.as_str(),
            "br" | "p"
                | "div"
                | "li"
                | "tr"
                | "td"
                | "th"
                | "h1"
                | "h2"
                | "h3"
                | "h4"
                | "h5"
                | "h6"
                | "section"
                | "article"
                | "header"
                | "footer"
                | "blockquote"
        ) {
            raw_text.push('\n');
        }
        cursor = tag_end + 1;
    }
    decode_entities(&raw_text)
        .lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

fn decode_entities(value: &str) -> String {
    let mut decoded = String::with_capacity(value.len());
    let mut cursor = 0;
    while cursor < value.len() {
        if value.as_bytes()[cursor] == b'&' {
            if let Some(relative_end) = value[cursor..].find(';') {
                let end = cursor + relative_end;
                if end - cursor <= 12 {
                    let entity = &value[cursor + 1..end];
                    let character = match entity {
                        "amp" => Some('&'),
                        "lt" => Some('<'),
                        "gt" => Some('>'),
                        "quot" => Some('"'),
                        "apos" | "#39" | "#x27" | "#X27" => Some('\''),
                        "nbsp" => Some(' '),
                        _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                            u32::from_str_radix(&entity[2..], 16)
                                .ok()
                                .and_then(char::from_u32)
                        }
                        _ if entity.starts_with('#') => {
                            entity[1..].parse::<u32>().ok().and_then(char::from_u32)
                        }
                        _ => None,
                    };
                    if let Some(character) = character {
                        decoded.push(character);
                        cursor = end + 1;
                        continue;
                    }
                }
            }
        }
        let character = value[cursor..]
            .chars()
            .next()
            .expect("cursor is on a character boundary");
        decoded.push(character);
        cursor += character.len_utf8();
    }
    decoded
}

fn truncate_chars(value: &str, limit: usize) -> String {
    let mut truncated = value.chars().take(limit).collect::<String>();
    if value.chars().count() > limit {
        truncated.push_str("\n[Page text truncated by CrewBot.] ");
    }
    truncated
}

fn find_ascii_case_insensitive(haystack: &str, needle: &str) -> Option<usize> {
    let needle = needle.as_bytes();
    if needle.is_empty() {
        return Some(0);
    }
    haystack
        .as_bytes()
        .windows(needle.len())
        .position(|window| window.eq_ignore_ascii_case(needle))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_results_unwrap_duckduckgo_links_and_keep_snippets() {
        let html = r#"
            <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs&amp;rut=abc">Example <b>docs</b></a>
            <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs&amp;rut=abc">A <b>short</b> description &amp; more.</a>
            <a class="result__a" href="javascript:alert(1)">Unsafe</a>
        "#;
        let base = Url::parse(SEARCH_ENDPOINT).unwrap();
        let results = parse_search_results(html, &base, 5);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0]["title"], "Example docs");
        assert_eq!(results[0]["url"], "https://example.com/docs");
        assert_eq!(results[0]["snippet"], "A short description & more.");
    }

    #[test]
    fn search_results_respect_the_requested_limit() {
        let html = r#"
            <a class="result__a" href="https://example.com/one">One</a>
            <a class="result__a" href="https://example.com/two">Two</a>
            <a class="result__a" href="https://example.com/three">Three</a>
        "#;
        let base = Url::parse(SEARCH_ENDPOINT).unwrap();
        let results = parse_search_results(html, &base, 2);
        assert_eq!(results.len(), 2);
        assert_eq!(results[1]["url"], "https://example.com/two");
    }

    #[test]
    fn page_text_skips_scripts_and_preserves_blocks() {
        let text =
            html_to_text("<h1>Title</h1><script>bad()</script><p>Hello &amp; <b>world</b></p>");
        assert_eq!(text, "Title\nHello & world");
    }

    #[test]
    fn only_public_internet_addresses_are_allowed() {
        for allowed in ["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"] {
            assert!(
                is_public_ip(allowed.parse().unwrap()),
                "expected {allowed} to be treated as public"
            );
        }
        for blocked in [
            "0.0.0.0",
            "10.0.0.1",
            "100.64.0.1",
            "127.0.0.1",
            "169.254.169.254",
            "172.16.0.1",
            "192.168.0.1",
            "192.0.2.1",
            "198.18.0.1",
            "198.51.100.7",
            "203.0.113.9",
            "224.0.0.1",
            "255.255.255.255",
            "::1",
            "fc00::1",
            "fe80::1",
            "2001::1",
            "2001:db8::1",
            "ff02::1",
            "::ffff:10.0.0.1",
        ] {
            assert!(
                !is_public_ip(blocked.parse().unwrap()),
                "expected {blocked} to be blocked"
            );
        }
    }

    #[tokio::test]
    async fn local_hosts_and_odd_ports_are_rejected_before_connecting() {
        for raw_url in [
            "http://127.0.0.1/",
            "http://[::1]/",
            "http://example.com:8080/",
            "https://user:pass@example.com/",
            "ftp://example.com/",
        ] {
            let url = Url::parse(raw_url).unwrap();
            let error = match public_client(&url).await {
                Ok(_) => panic!("expected {raw_url} to be rejected"),
                Err(error) => error,
            };
            assert!(
                error.contains("public")
                    || error.contains("standard HTTP")
                    || error.contains("username or password")
                    || error.contains("HTTP and HTTPS"),
                "unexpected error for {raw_url}: {error}"
            );
        }
    }

    #[test]
    fn tool_definitions_cover_only_read_only_web_tools() {
        let definitions = tool_definitions();
        let names = definitions
            .iter()
            .map(|definition| definition["function"]["name"].as_str().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(names, vec![WEB_SEARCH_TOOL, OPEN_WEBPAGE_TOOL]);
        assert!(is_tool(WEB_SEARCH_TOOL));
        assert!(is_tool(OPEN_WEBPAGE_TOOL));
        assert!(!is_tool(crate::skills::MCP_TOOL_USE_SKILL_ID));
        assert!(tool_description(WEB_SEARCH_TOOL)
            .unwrap()
            .contains("DuckDuckGo"));
        assert!(tool_description(OPEN_WEBPAGE_TOOL)
            .unwrap()
            .contains("GET request"));
    }

    #[tokio::test]
    #[ignore = "uses the public Internet"]
    async fn live_search_and_page_read_work() {
        let search = web_search(&json!({
            "query": "Rust programming language",
            "max_results": 3
        }))
        .await
        .unwrap();
        let results = search["results"].as_array().unwrap();
        assert!(!results.is_empty());
        let url = results[0]["url"].as_str().unwrap();
        let page = open_webpage(&json!({ "url": url })).await.unwrap();
        assert!(!page["text"].as_str().unwrap().trim().is_empty());
    }

    #[test]
    fn long_page_text_is_truncated_with_a_notice() {
        let text = truncate_chars("abcdef", 3);
        assert_eq!(text, "abc\n[Page text truncated by CrewBot.] ");
    }
}
