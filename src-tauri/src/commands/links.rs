//! Lightweight CORS-free URL metadata & oEmbed fetcher for website, YouTube, Pinterest & social links.

use super::common::run_blocking;
use serde::Serialize;
use serde_json::Value;
use std::process::Command;

const MAX_URL_LENGTH: usize = 2048;
const MAX_PATH_SEGMENTS: usize = 64;
const HEAD_SCAN_BYTES: usize = 196_608; // 192KB covers large social/SPA <head> sections

#[derive(Debug, Clone, Serialize)]
pub struct LinkMetadata {
    pub url: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub image: Option<String>,
    pub favicon: Option<String>,
    pub site_name: Option<String>,
    pub author: Option<String>,
}

fn decode_numeric_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(idx) = rest.find("&#") {
        out.push_str(&rest[..idx]);
        let after = &rest[idx + 2..];
        if let Some(semi) = after.find(';') {
            if semi <= 8 {
                let code_str = &after[..semi];
                let parsed = if let Some(hex) = code_str.strip_prefix('x').or_else(|| code_str.strip_prefix('X')) {
                    u32::from_str_radix(hex, 16).ok()
                } else {
                    code_str.parse::<u32>().ok()
                };
                if let Some(ch) = parsed.and_then(char::from_u32) {
                    out.push(ch);
                    rest = &after[semi + 1..];
                    continue;
                }
            }
        }
        out.push_str("&#");
        rest = after;
    }
    out.push_str(rest);
    out
}

fn clean_text(input: &str, max_chars: usize) -> Option<String> {
    let named = input
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ");
    let decoded = decode_numeric_entities(&named);
    let collapsed = decoded.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        return None;
    }
    if collapsed.chars().count() > max_chars {
        let truncated: String = collapsed.chars().take(max_chars.saturating_sub(1)).collect();
        Some(format!("{}…", truncated.trim_end()))
    } else {
        Some(collapsed)
    }
}

fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

fn extract_tag_content(html: &str, open_tag: &str, close_tag: &str, max_chars: usize) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let start = lower.find(open_tag)?;
    let after_open = html.get(start + open_tag.len()..)?;
    let gt_offset = after_open.find('>')?;
    let body_start = start + open_tag.len() + gt_offset + 1;
    let rest_lower = lower.get(body_start..)?;
    let end_rel = rest_lower.find(close_tag)?;
    let raw = html.get(body_start..body_start + end_rel)?;
    clean_text(raw, max_chars)
}

fn extract_attr(tag: &str, attr_name: &str, max_chars: usize) -> Option<String> {
    let lower = tag.to_ascii_lowercase();
    let needle = format!("{}=", attr_name);
    let mut search_from = 0;
    while let Some(rel) = lower.get(search_from..)?.find(&needle) {
        let idx = search_from + rel;
        // Ensure attribute name is preceded by whitespace (not a suffix like `data-content=`)
        if idx > 0 {
            let prev = tag.as_bytes()[idx - 1];
            if !prev.is_ascii_whitespace() {
                search_from = idx + needle.len();
                continue;
            }
        }
        let rest = tag.get(idx + needle.len()..)?.trim_start();
        let quote = rest.chars().next()?;
        if quote == '"' || quote == '\'' {
            let inner = rest.get(1..)?;
            let end = inner.find(quote)?;
            return clean_text(inner.get(..end)?, max_chars);
        } else {
            let end = rest
                .find(|c: char| c.is_whitespace() || c == '>' || c == '/')
                .unwrap_or(rest.len());
            return clean_text(rest.get(..end)?, max_chars);
        }
    }
    None
}

fn extract_meta_content(html: &str, keys: &[&str], max_chars: usize) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let mut pos = 0;
    while let Some(rel) = lower.get(pos..)?.find("<meta") {
        let start = pos + rel;
        let end_rel = lower.get(start..)?.find('>')?;
        let tag = html.get(start..=start + end_rel)?;
        let prop = extract_attr(tag, "property", 64)
            .or_else(|| extract_attr(tag, "name", 64))
            .or_else(|| extract_attr(tag, "itemprop", 64));
        if let Some(p) = prop {
            let p_lower = p.to_ascii_lowercase();
            if keys.iter().any(|k| *k == p_lower) {
                if let Some(content) = extract_attr(tag, "content", max_chars) {
                    return Some(content);
                }
            }
        }
        pos = start + end_rel + 1;
    }
    None
}

fn resolve_relative_url(raw: &str, origin: Option<&str>) -> Option<String> {
    let resolved = if raw.starts_with("//") {
        format!("https:{}", raw)
    } else if raw.starts_with('/') {
        origin.map(|o| format!("{}{}", o, raw))?
    } else {
        raw.to_string()
    };
    if (resolved.starts_with("http://") || resolved.starts_with("https://"))
        && resolved.len() <= MAX_URL_LENGTH
    {
        Some(resolved)
    } else {
        None
    }
}

fn extract_link_icon(html: &str, origin: Option<&str>) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let mut pos = 0;
    while let Some(rel) = lower.get(pos..)?.find("<link") {
        let start = pos + rel;
        let end_rel = lower.get(start..)?.find('>')?;
        let tag = html.get(start..=start + end_rel)?;
        if let Some(rel_attr) = extract_attr(tag, "rel", 64) {
            let rel_lower = rel_attr.to_ascii_lowercase();
            if rel_lower.contains("icon") {
                if let Some(href) = extract_attr(tag, "href", MAX_URL_LENGTH) {
                    if let Some(resolved) = resolve_relative_url(&href, origin) {
                        return Some(resolved);
                    }
                }
            }
        }
        pos = start + end_rel + 1;
    }
    None
}

fn host_of(url: &str) -> Option<String> {
    let scheme_end = url.find("://")?;
    let rest = &url[scheme_end + 3..];
    let authority_end = rest
        .find(|c: char| c == '/' || c == '?' || c == '#')
        .unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    let host = authority.split(':').next()?.to_ascii_lowercase();
    Some(host.trim_start_matches("www.").to_string())
}

fn origin_of(url: &str) -> Option<String> {
    let scheme_end = url.find("://")?;
    let after_scheme = &url[scheme_end + 3..];
    let host_end = after_scheme
        .find(|c: char| c == '/' || c == '?' || c == '#')
        .unwrap_or(after_scheme.len());
    Some(format!("{}{}", &url[..scheme_end + 3], &after_scheme[..host_end]))
}

/// Validates that a URL is safe to fetch remotely (public HTTP/HTTPS host, bounded length & depth).
fn is_valid_fetchable_url(url: &str) -> bool {
    if url.is_empty() || url.len() > MAX_URL_LENGTH {
        return false;
    }
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return false;
    }
    if url.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return false;
    }
    if url.to_ascii_lowercase().contains("%00") {
        return false;
    }
    if !lumina_core::is_safe_external_url(url) {
        return false;
    }

    let scheme_end = match url.find("://") {
        Some(idx) => idx,
        None => return false,
    };
    let rest = &url[scheme_end + 3..];
    let authority_end = rest
        .find(|c: char| c == '/' || c == '?' || c == '#')
        .unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    if authority.is_empty() || authority.contains('@') {
        return false;
    }

    let host = if authority.starts_with('[') {
        return false;
    } else {
        authority.split(':').next().unwrap_or("").to_ascii_lowercase()
    };

    if host.is_empty()
        || host.len() > 253
        || host == "localhost"
        || host.ends_with(".local")
        || host == "0.0.0.0"
        || host.chars().all(|c| c.is_ascii_digit())
        || host.starts_with("127.")
        || host.starts_with("10.")
        || host.starts_with("192.168.")
        || host.starts_with("169.254.")
        || !host.contains('.')
        || host.contains("..")
        || host.starts_with('.')
        || host.ends_with('.')
    {
        return false;
    }

    let path_and_more = &rest[authority_end..];
    let path_end = path_and_more
        .find(|c: char| c == '?' || c == '#')
        .unwrap_or(path_and_more.len());
    let path = &path_and_more[..path_end];
    let segment_count = path.split('/').filter(|s| !s.is_empty()).count();
    segment_count <= MAX_PATH_SEGMENTS
}

fn curl_fetch(url: &str, user_agent: &str, max_time: &str) -> Result<String, String> {
    let mut cmd = Command::new("curl");
    cmd.args([
        "-sL",
        "--compressed",
        "--max-redirs",
        "6",
        "--max-time",
        max_time,
        "-A",
        user_agent,
        "-H",
        "Accept: text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
        "-H",
        "Accept-Language: en-US,en;q=0.9",
        url,
    ]);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }

    match cmd.output() {
        Ok(output) => Ok(String::from_utf8_lossy(&output.stdout).into_owned()),
        Err(curl_err) => {
            // Fallback to `wget` on minimal Linux environments where `curl` is not installed
            #[cfg(target_os = "linux")]
            {
                let mut wget = Command::new("wget");
                wget.args([
                    "-q",
                    "-O",
                    "-",
                    "--max-redirect=6",
                    &format!("--timeout={}", max_time),
                    "--user-agent",
                    user_agent,
                    "--header",
                    "Accept: text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
                    "--header",
                    "Accept-Language: en-US,en;q=0.9",
                    url,
                ]);
                if let Ok(output) = wget.output() {
                    return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
                }
            }
            Err(format!("Failed to fetch metadata: {}", curl_err))
        }
    }
}

fn is_social_preview_host(host: &str) -> bool {
    host == "youtube.com"
        || host == "youtu.be"
        || host == "m.youtube.com"
        || host == "music.youtube.com"
        || host == "pin.it"
        || host.contains("pinterest.")
        || host == "x.com"
        || host == "twitter.com"
        || host.ends_with(".twitter.com")
        || host == "instagram.com"
        || host.ends_with(".instagram.com")
        || host == "threads.net"
        || host == "facebook.com"
        || host == "fb.watch"
        || host == "linkedin.com"
        || host == "tiktok.com"
        || host.ends_with(".tiktok.com")
        || host == "reddit.com"
        || host.ends_with(".reddit.com")
        || host == "redd.it"
}

fn oembed_endpoint_for(host: &str, url: &str) -> Option<String> {
    let encoded = url_encode(url);
    if host == "youtube.com" || host == "youtu.be" || host == "m.youtube.com" || host == "music.youtube.com" {
        Some(format!("https://www.youtube.com/oembed?format=json&url={}", encoded))
    } else if host.contains("pinterest.") {
        Some(format!("https://www.pinterest.com/oembed.json?url={}", encoded))
    } else if host == "x.com" || host == "twitter.com" || host == "mobile.twitter.com" {
        Some(format!("https://publish.twitter.com/oembed?omit_script=true&url={}", encoded))
    } else if host == "tiktok.com" || host.ends_with(".tiktok.com") {
        Some(format!("https://www.tiktok.com/oembed?url={}", encoded))
    } else if host == "reddit.com" || host.ends_with(".reddit.com") || host == "redd.it" {
        Some(format!("https://www.reddit.com/oembed?url={}", encoded))
    } else if host == "open.spotify.com" {
        Some(format!("https://open.spotify.com/oembed?url={}", encoded))
    } else if host == "vimeo.com" {
        Some(format!("https://vimeo.com/api/oembed.json?url={}", encoded))
    } else {
        None
    }
}

fn try_fetch_oembed(endpoint: &str) -> Option<(Option<String>, Option<String>, Option<String>, Option<String>)> {
    let body = curl_fetch(endpoint, "Mozilla/5.0 (compatible; Brinsharp/1.5)", "4").ok()?;
    let json: Value = serde_json::from_str(&body).ok()?;
    let title = json
        .get("title")
        .and_then(Value::as_str)
        .and_then(|s| clean_text(s, 200));
    let author = json
        .get("author_name")
        .and_then(Value::as_str)
        .and_then(|s| clean_text(s, 100));
    let provider = json
        .get("provider_name")
        .and_then(Value::as_str)
        .and_then(|s| clean_text(s, 80));
    let thumb = json
        .get("thumbnail_url")
        .and_then(Value::as_str)
        .and_then(|s| resolve_relative_url(s, None));

    if title.is_some() || thumb.is_some() || author.is_some() {
        Some((title, author, provider, thumb))
    } else {
        None
    }
}

/// Parses public `x.com/<user>/status/<id>` or `twitter.com/<user>/status/<id>` URLs.
fn parse_x_status_url(url: &str) -> Option<(String, String)> {
    let lower = url.to_ascii_lowercase();
    let without_scheme = lower
        .strip_prefix("https://")
        .or_else(|| lower.strip_prefix("http://"))?;
    let (host, rest) = without_scheme.split_once('/')?;
    let clean_host = host.split(':').next().unwrap_or(host);
    if !matches!(
        clean_host,
        "x.com" | "www.x.com" | "mobile.x.com" | "twitter.com" | "www.twitter.com" | "mobile.twitter.com"
    ) {
        return None;
    }
    let parts: Vec<&str> = rest
        .split('?')
        .next()
        .unwrap_or(rest)
        .split('#')
        .next()
        .unwrap_or(rest)
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    if parts.len() >= 3 && parts[1] == "status" && parts[2].chars().all(|c| c.is_ascii_digit()) {
        return Some((parts[0].to_string(), parts[2].to_string()));
    }
    None
}

struct XPostData {
    author: Option<String>,
    text: Option<String>,
    image_urls: Vec<String>,
    video_urls: Vec<String>,
}

/// Fetches public X.com post metadata & all attached full-res image + video URLs via free `api.fxtwitter.com`
/// (with `api.vxtwitter.com` fallback). Zero API key required.
fn try_fetch_x_post(user: &str, status_id: &str) -> Option<XPostData> {
    let fx_url = format!("https://api.fxtwitter.com/{user}/status/{status_id}");
    if let Ok(body) = curl_fetch(&fx_url, "Brinsharp-Desktop/4.0", "6") {
        if let Ok(json) = serde_json::from_str::<Value>(&body) {
            if let Some(tweet) = json.get("tweet") {
                let author_name = tweet
                    .get("author")
                    .and_then(|a| a.get("name"))
                    .and_then(Value::as_str)
                    .and_then(|s| clean_text(s, 80));
                let handle = tweet
                    .get("author")
                    .and_then(|a| a.get("screen_name"))
                    .and_then(Value::as_str)
                    .map(|s| format!("@{s}"));
                let author = match (author_name, handle) {
                    (Some(n), Some(h)) => Some(format!("{n} ({h})")),
                    (Some(n), None) => Some(n),
                    (None, Some(h)) => Some(h),
                    _ => None,
                };
                let text = tweet
                    .get("text")
                    .and_then(Value::as_str)
                    .and_then(|s| clean_text(s, 320));
                let mut image_urls: Vec<String> = Vec::new();
                let mut video_urls: Vec<String> = Vec::new();
                if let Some(photos) = tweet
                    .get("media")
                    .and_then(|m| m.get("photos"))
                    .and_then(Value::as_array)
                {
                    for p in photos {
                        if let Some(u) = p.get("url").and_then(Value::as_str) {
                            if let Some(clean_u) = resolve_relative_url(u, None) {
                                image_urls.push(clean_u);
                            }
                        }
                    }
                }
                if let Some(videos) = tweet
                    .get("media")
                    .and_then(|m| m.get("videos"))
                    .and_then(Value::as_array)
                {
                    for v in videos {
                        if let Some(u) = v.get("url").and_then(Value::as_str) {
                            if let Some(clean_u) = resolve_relative_url(u, None) {
                                if !video_urls.contains(&clean_u) {
                                    video_urls.push(clean_u);
                                }
                            }
                        }
                        if image_urls.is_empty() {
                            if let Some(thumb) = v.get("thumbnail_url").and_then(Value::as_str) {
                                if let Some(clean_t) = resolve_relative_url(thumb, None) {
                                    image_urls.push(clean_t);
                                }
                            }
                        }
                    }
                }
                if author.is_some() || text.is_some() || !image_urls.is_empty() || !video_urls.is_empty() {
                    return Some(XPostData {
                        author,
                        text,
                        image_urls,
                        video_urls,
                    });
                }
            }
        }
    }

    let vx_url = format!("https://api.vxtwitter.com/{user}/status/{status_id}");
    if let Ok(body) = curl_fetch(&vx_url, "Brinsharp-Desktop/4.0", "6") {
        if let Ok(json) = serde_json::from_str::<Value>(&body) {
            let author = json
                .get("user_name")
                .and_then(Value::as_str)
                .and_then(|s| clean_text(s, 80));
            let text = json
                .get("text")
                .and_then(Value::as_str)
                .and_then(|s| clean_text(s, 320));
            let mut image_urls: Vec<String> = Vec::new();
            let mut video_urls: Vec<String> = Vec::new();
            if let Some(media) = json.get("media_extended").and_then(Value::as_array) {
                for m in media {
                    let kind = m.get("type").and_then(Value::as_str).unwrap_or("");
                    if kind == "image" {
                        if let Some(u) = m.get("url").and_then(Value::as_str) {
                            if let Some(clean_u) = resolve_relative_url(u, None) {
                                image_urls.push(clean_u);
                            }
                        }
                    } else if kind == "video" || kind == "gif" {
                        if let Some(u) = m.get("url").and_then(Value::as_str) {
                            if let Some(clean_u) = resolve_relative_url(u, None) {
                                if !video_urls.contains(&clean_u) {
                                    video_urls.push(clean_u);
                                }
                            }
                        }
                        if image_urls.is_empty() {
                            if let Some(thumb) = m.get("thumbnail_url").and_then(Value::as_str) {
                                if let Some(clean_t) = resolve_relative_url(thumb, None) {
                                    image_urls.push(clean_t);
                                }
                            }
                        }
                    }
                }
            }
            if author.is_some() || text.is_some() || !image_urls.is_empty() || !video_urls.is_empty() {
                return Some(XPostData {
                    author,
                    text,
                    image_urls,
                    video_urls,
                });
            }
        }
    }

    None
}

#[derive(Debug, Serialize)]
pub struct PostMediaResult {
    pub images: Vec<String>,
    pub videos: Vec<String>,
}

fn is_direct_video_file_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    let without_query = lower.split('?').next().unwrap_or(&lower);
    let clean = without_query.split('#').next().unwrap_or(without_query);
    clean.ends_with(".mp4")
        || clean.ends_with(".webm")
        || clean.ends_with(".mov")
        || clean.ends_with(".m4v")
        || clean.ends_with(".ogv")
}

/// Extracts direct HTTPS `.mp4` / `.webm` video URLs from HTML (Pinterest `v*.pinimg.com/videos/...mp4`
/// plus HLS `.m3u8` -> `mc/720p/...mp4` derivation, OpenGraph `og:video`, `twitter:player:stream`).
fn extract_html_video_urls(html: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    let mut push_unique = |raw: &str| {
        let unescaped = raw
            .replace("\\u002F", "/")
            .replace("\\u002f", "/")
            .replace("\\/", "/")
            .replace("&amp;", "&");
        if let Some(clean) = resolve_relative_url(&unescaped, None) {
            if is_direct_video_file_url(&clean) && !found.contains(&clean) {
                found.push(clean);
            }
        }
    };

    // 1. OpenGraph / Twitter meta video tags
    if let Some(meta_vid) = extract_meta_content(
        html,
        &["og:video:secure_url", "og:video", "twitter:player:stream"],
        500,
    ) {
        push_unique(&meta_vid);
    }

    // 2. Scan embedded JSON / HTML for direct HTTPS `.mp4` / `.webm` URLs AND Pinterest HLS `.m3u8`
    let normalized = html
        .replace("\\u002F", "/")
        .replace("\\u002f", "/")
        .replace("\\/", "/")
        .replace("&amp;", "&");
    let mut hls_candidates: Vec<String> = Vec::new();
    let mut scan = normalized.as_str();
    while let Some(pos) = scan.find("https://") {
        let rest = &scan[pos..];
        let end = rest
            .find(|c: char| matches!(c, '"' | '\'' | '<' | '>' | ' ' | '\n' | '\r' | '\t' | ')' | ']'))
            .unwrap_or(rest.len());
        let candidate = &rest[..end];
        if candidate.len() <= 500 {
            if is_direct_video_file_url(candidate) {
                push_unique(candidate);
            } else {
                let low = candidate.to_ascii_lowercase();
                if low.contains("pinimg.com/videos/") && low.ends_with(".m3u8") {
                    if !hls_candidates.contains(&candidate.to_string()) {
                        hls_candidates.push(candidate.to_string());
                    }
                }
            }
        }
        let step = (pos + end).min(scan.len());
        if step <= pos {
            break;
        }
        scan = &scan[step..];
    }

    // 3. Derive direct Pinterest MP4 fallback URLs from HLS `.m3u8` when Pinterest only exposes HLS in HTML
    for hls in hls_candidates {
        if let Some(idx) = hls.find("/videos/iht/hls/") {
            let prefix = &hls[..idx];
            let tail = &hls[idx + "/videos/iht/hls/".len()..];
            if let Some(stem) = tail.strip_suffix(".m3u8") {
                push_unique(&format!("{prefix}/videos/mc/720p/{stem}.mp4"));
                push_unique(&format!("{prefix}/videos/mc/expMp4/{stem}.mp4"));
            }
        }
    }

    // Prefer highest-resolution MP4 first
    found.sort_by_key(|u| {
        let l = u.to_ascii_lowercase();
        if l.contains("1080p") {
            0
        } else if l.contains("720p") {
            1
        } else if l.contains("expmp4") || l.contains("mc/720") {
            2
        } else {
            3
        }
    });
    found
}

#[tauri::command]
pub async fn fetch_post_media(url: String) -> Result<PostMediaResult, String> {
    let trimmed = url.trim().to_string();
    if !is_valid_fetchable_url(&trimmed) {
        return Err("Unsupported or invalid URL.".to_string());
    }

    // 1. Direct video file URL (.mp4 / .webm / .mov / .m4v)
    if is_direct_video_file_url(&trimmed) {
        return Ok(PostMediaResult {
            images: Vec::new(),
            videos: vec![trimmed],
        });
    }

    // 2. X / Twitter status post (returns both videos and photos)
    if let Some((user, status_id)) = parse_x_status_url(&trimmed) {
        return run_blocking(move || {
            let post = try_fetch_x_post(&user, &status_id)
                .ok_or_else(|| "Could not fetch this X.com post (it may be private or deleted).".to_string())?;
            let images = if !post.video_urls.is_empty() && post.image_urls.len() <= 1 {
                // If this is a pure video post, don't duplicate its poster thumbnail as an extra image
                Vec::new()
            } else {
                post.image_urls
            };
            if images.is_empty() && post.video_urls.is_empty() {
                return Err("No downloadable images or videos found in this post.".to_string());
            }
            Ok(PostMediaResult {
                images,
                videos: post.video_urls,
            })
        })
        .await;
    }

    // 3. Pinterest / general public webpages (extracts direct MP4/WebM videos, falls back to og:image)
    run_blocking(move || {
        let ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
        let html = curl_fetch(&trimmed, ua, "8")
            .map_err(|_| "Could not load page to inspect media.".to_string())?;
        let mut videos = extract_html_video_urls(&html);
        // Keep up to 3 ranked quality/variant candidates so frontend can fall back if one 404s
        if videos.len() > 3 {
            videos.truncate(3);
        }
        let mut images: Vec<String> = Vec::new();
        if videos.is_empty() {
            if let Some(og_img) = extract_meta_content(
                &html,
                &["og:image:secure_url", "og:image", "twitter:image"],
                500,
            ) {
                if let Some(clean_img) = resolve_relative_url(&og_img, origin_of(&trimmed).as_deref()) {
                    images.push(clean_img);
                }
            }
        }
        if videos.is_empty() && images.is_empty() {
            return Err("No downloadable video or image found on this link.".to_string());
        }
        Ok(PostMediaResult { images, videos })
    })
    .await
}

#[tauri::command]
pub async fn fetch_x_post_images(url: String) -> Result<Vec<String>, String> {
    let trimmed = url.trim().to_string();
    let (user, status_id) = parse_x_status_url(&trimmed)
        .ok_or_else(|| "Not a valid X.com / Twitter status link.".to_string())?;
    run_blocking(move || {
        let post = try_fetch_x_post(&user, &status_id)
            .ok_or_else(|| "Could not fetch this X.com post (it may be private or deleted).".to_string())?;
        if post.image_urls.is_empty() {
            return Err("No images found in this X.com post.".to_string());
        }
        Ok(post.image_urls)
    })
    .await
}

#[tauri::command]
pub async fn fetch_link_metadata(url: String) -> Result<LinkMetadata, String> {
    let trimmed = url.trim().to_string();
    if !is_valid_fetchable_url(&trimmed) {
        return Err("Unsupported or invalid URL".to_string());
    }

    run_blocking(move || {
        let origin = origin_of(&trimmed);
        let host = host_of(&trimmed).unwrap_or_default();
        let default_favicon = origin.as_ref().map(|o| format!("{}/favicon.ico", o));

        let mut title: Option<String> = None;
        let mut description: Option<String> = None;
        let mut image: Option<String> = None;
        let mut site_name: Option<String> = None;
        let mut author: Option<String> = None;
        let mut favicon: Option<String> = default_favicon;

        // 0. For public X.com / Twitter status posts, fetch rich text + image thumbnail via fxtwitter/vxtwitter
        if let Some((x_user, x_id)) = parse_x_status_url(&trimmed) {
            if let Some(post) = try_fetch_x_post(&x_user, &x_id) {
                author = post.author;
                description = post.text;
                title = author.clone().or_else(|| Some("Post on X".to_string()));
                site_name = Some("X".to_string());
                image = post.image_urls.into_iter().next();
                if title.is_some() && image.is_some() {
                    return Ok(LinkMetadata {
                        url: trimmed,
                        title,
                        description,
                        image,
                        favicon,
                        site_name,
                        author,
                    });
                }
            }
        }

        // 1. Try native oEmbed first for YouTube, Pinterest, X, TikTok, Reddit, Spotify, Vimeo
        if let Some(oembed_url) = oembed_endpoint_for(&host, &trimmed) {
            if let Some((oe_title, oe_author, oe_provider, oe_thumb)) = try_fetch_oembed(&oembed_url) {
                title = oe_title;
                author = oe_author;
                site_name = oe_provider;
                image = oe_thumb;
            }
        }

        // 2. Fetch HTML OpenGraph metadata when we still need title, description, or thumbnail
        //    (Always runs for pin.it, Instagram, general websites, or when oEmbed lacked an image)
        let needs_html = title.is_none() || image.is_none() || description.is_none();
        // Skip heavy HTML fetch for YouTube when oEmbed already succeeded (thumbnail is deterministic)
        let is_youtube = host == "youtube.com" || host == "youtu.be" || host == "m.youtube.com" || host == "music.youtube.com";
        if needs_html && !(is_youtube && title.is_some()) {
            let ua = if is_social_preview_host(&host) {
                "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"
            } else {
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            };

            if let Ok(raw) = curl_fetch(&trimmed, ua, "5") {
                let head = if raw.len() > HEAD_SCAN_BYTES {
                    let mut cut = HEAD_SCAN_BYTES;
                    while cut > 0 && !raw.is_char_boundary(cut) {
                        cut -= 1;
                    }
                    &raw[..cut]
                } else {
                    &raw
                };

                if title.is_none() {
                    title = extract_meta_content(head, &["og:title", "twitter:title"], 200)
                        .or_else(|| extract_tag_content(head, "<title", "</title>", 200));
                }
                if description.is_none() {
                    description = extract_meta_content(
                        head,
                        &["og:description", "twitter:description", "description"],
                        320,
                    );
                }
                if image.is_none() {
                    image = extract_meta_content(
                        head,
                        &[
                            "og:image:secure_url",
                            "og:image",
                            "twitter:image:src",
                            "twitter:image",
                            "image",
                        ],
                        MAX_URL_LENGTH,
                    )
                    .and_then(|img| resolve_relative_url(&img, origin.as_deref()));
                }
                if site_name.is_none() {
                    site_name = extract_meta_content(head, &["og:site_name"], 80);
                }
                if author.is_none() {
                    author = extract_meta_content(head, &["author", "twitter:creator"], 80);
                }
                if let Some(icon) = extract_link_icon(head, origin.as_deref()) {
                    favicon = Some(icon);
                }
            }
        }

        // For X/Twitter when title is missing, promote author as readable headline
        if title.is_none() && author.is_some() {
            title = author.clone();
        }

        Ok(LinkMetadata {
            url: trimmed,
            title,
            description,
            image,
            favicon,
            site_name,
            author,
        })
    })
    .await
}

const IN_APP_BROWSER_LABEL: &str = "lumina-browser";
const LUMINA_BROWSER_ACTION_HOST: &str = "lumina-action.invalid";

/// Minimal initialization script for the borderless Lumina Browser WebView:
/// hides visible scrollbars (while preserving wheel/trackpad/keyboard scrolling)
/// and binds Escape to close the window with zero Tauri IPC privileges.
const LUMINA_BROWSER_CONTROLS_SCRIPT: &str = r#"(function() {
  if (window !== window.top) return;
  var ACTION_HOST = 'https://lumina-action.invalid/';
  function triggerAction(name) {
    try { window.location.assign(ACTION_HOST + name); } catch (_) {}
  }

  function injectScrollbarHide() {
    var root = document.head || document.documentElement;
    if (!root || document.getElementById('__lumina_hide_scrollbars')) return;
    var style = document.createElement('style');
    style.id = '__lumina_hide_scrollbars';
    style.textContent =
      'html, body, * { scrollbar-width: none !important; -ms-overflow-style: none !important; }' +
      'html::-webkit-scrollbar, body::-webkit-scrollbar, *::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }';
    root.appendChild(style);
  }

  injectScrollbarHide();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectScrollbarHide, { once: true });
  }

  window.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' || e.key === 'Esc') {
      triggerAction('close');
    }
  }, true);
})();"#;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InAppBrowserBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Computes YouTube-modal-matched logical bounds (x, y, width, height) centered inside `main`,
/// leaving a clean aligned strip directly above the browser for the external-open & close icons.
fn compute_centered_browser_bounds(app: &tauri::AppHandle) -> (Option<(f64, f64)>, f64, f64, Option<InAppBrowserBounds>) {
    use tauri::Manager;
    if let Some(main) = app.get_webview_window("main") {
        let scale = main.scale_factor().unwrap_or(1.0).max(0.5);
        if let (Ok(pos), Ok(size)) = (main.inner_position(), main.inner_size()) {
            let main_x = pos.x as f64 / scale;
            let main_y = pos.y as f64 / scale;
            let main_w = size.width as f64 / scale;
            let main_h = size.height as f64 / scale;
            let w = ((main_w * 0.90).min(1240.0).max(480.0)).round();
            let h = ((main_h * 0.84)
                .min(760.0)
                .min((main_h - 92.0).max(360.0))
                .max(360.0))
            .round();
            let rel_x = ((main_w - w) / 2.0).round();
            let rel_y = ((main_h - h) / 2.0 + 14.0).round();
            let x = main_x + rel_x;
            let y = main_y + rel_y;
            return (
                Some((x, y)),
                w,
                h,
                Some(InAppBrowserBounds {
                    x: rel_x,
                    y: rel_y,
                    width: w,
                    height: h,
                }),
            );
        }
    }
    (None, 1140.0, 740.0, None)
}

/// Keeps `lumina-browser` aligned with `main` if `main` moves or resizes, and ensures it stays
/// visible above `main` when returning from another application.
pub fn sync_in_app_browser_with_main(app: &tauri::AppHandle, re_raise: bool) {
    use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, Position, Size};
    let Some(browser) = app.get_webview_window(IN_APP_BROWSER_LABEL) else {
        return;
    };
    let (origin, width, height, rel) = compute_centered_browser_bounds(app);
    let _ = browser.set_size(Size::Logical(LogicalSize::new(width, height)));
    if let Some((x, y)) = origin {
        let _ = browser.set_position(Position::Logical(LogicalPosition::new(x, y)));
    }
    if re_raise {
        let _ = browser.unminimize();
        let _ = browser.show();
    }
    if let (Some(main), Ok(b_pos), Ok(b_size)) = (
        app.get_webview_window("main"),
        browser.inner_position(),
        browser.inner_size(),
    ) {
        if let Ok(m_pos) = main.inner_position() {
            let scale = main.scale_factor().unwrap_or(1.0).max(0.5);
            let actual = InAppBrowserBounds {
                x: (b_pos.x - m_pos.x) as f64 / scale,
                y: (b_pos.y - m_pos.y) as f64 / scale,
                width: b_size.width as f64 / scale,
                height: b_size.height as f64 / scale,
            };
            let _ = app.emit_to("main", "lumina-browser:bounds", actual);
            return;
        }
    }
    if let Some(bounds) = rel {
        let _ = app.emit_to("main", "lumina-browser:bounds", bounds);
    }
}

/// Opens any validated http/https website (or Lumina's own local demo site preview) inside
/// a borderless, sandboxed native Tauri WebView modal (`lumina-browser`, zero Tauri IPC),
/// centered over Lumina's main window with exact-aligned top-right controls.
#[tauri::command]
pub async fn open_in_app_browser(
    app: tauri::AppHandle,
    url: String,
    title: Option<String>,
) -> Result<Option<InAppBrowserBounds>, String> {
    use tauri::{
        Emitter, LogicalPosition, LogicalSize, Manager, Position, Size, Url, WebviewUrl,
        WebviewWindowBuilder, WindowEvent,
    };

    let trimmed = url.trim().to_string();
    let is_local_site = super::sites::is_local_demo_site_url(&trimmed);
    if !is_local_site && !is_valid_fetchable_url(&trimmed) {
        return Err("Unsupported or invalid URL".to_string());
    }

    let parsed = Url::parse(&trimmed).map_err(|e| format!("Invalid URL: {}", e))?;
    let host = host_of(&trimmed).unwrap_or_else(|| "Web".to_string());
    let window_title = match title.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(t) => format!("{} — Brinsharp Browser", t),
        None => format!("{} — Brinsharp Browser", host),
    };

    let (origin, width, height, rel_bounds) = compute_centered_browser_bounds(&app);

    let compute_actual_bounds = |browser: &tauri::WebviewWindow| -> Option<InAppBrowserBounds> {
        let main = app.get_webview_window("main")?;
        let scale = main.scale_factor().unwrap_or(1.0).max(0.5);
        let m_pos = main.inner_position().ok()?;
        let b_pos = browser.inner_position().ok()?;
        let b_size = browser.inner_size().ok()?;
        Some(InAppBrowserBounds {
            x: (b_pos.x - m_pos.x) as f64 / scale,
            y: (b_pos.y - m_pos.y) as f64 / scale,
            width: b_size.width as f64 / scale,
            height: b_size.height as f64 / scale,
        })
    };

    if let Some(existing) = app.get_webview_window(IN_APP_BROWSER_LABEL) {
        let _ = existing.navigate(parsed);
        let _ = existing.set_title(&window_title);
        let _ = existing.set_decorations(false);
        let _ = existing.set_size(Size::Logical(LogicalSize::new(width, height)));
        if let Some((x, y)) = origin {
            let _ = existing.set_position(Position::Logical(LogicalPosition::new(x, y)));
        }
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(compute_actual_bounds(&existing).or(rel_bounds));
    }

    let nav_app = app.clone();
    let mut builder =
        WebviewWindowBuilder::new(&app, IN_APP_BROWSER_LABEL, WebviewUrl::External(parsed))
            .title(&window_title)
            .inner_size(width, height)
            .min_inner_size(480.0, 360.0)
            .resizable(false)
            .decorations(false)
            .shadow(true)
            .skip_taskbar(true)
            .focused(true)
            .initialization_script(LUMINA_BROWSER_CONTROLS_SCRIPT)
            .on_navigation(move |nav_url| {
                if nav_url.host_str() == Some(LUMINA_BROWSER_ACTION_HOST) {
                    let action = nav_url.path().trim_matches('/');
                    let handle = nav_app.clone();
                    if action == "external" {
                        let _ = handle.emit_to("main", "lumina-browser:closed", ());
                        if let Some(win) = handle.get_webview_window(IN_APP_BROWSER_LABEL) {
                            if let Ok(curr) = win.url() {
                                let s = curr.to_string();
                                if s.starts_with("http://") || s.starts_with("https://") {
                                    let _ = open::that(&s);
                                }
                            }
                            let _ = win.close();
                        }
                    } else if action == "close" {
                        let _ = handle.emit_to("main", "lumina-browser:closed", ());
                        if let Some(win) = handle.get_webview_window(IN_APP_BROWSER_LABEL) {
                            let _ = win.close();
                        }
                    }
                    return false;
                }
                true
            });

    if let Some(main_win) = app.get_webview_window("main") {
        builder = builder
            .parent(&main_win)
            .map_err(|e| format!("Failed to attach parent window: {}", e))?;
    }

    builder = if let Some((x, y)) = origin {
        builder.position(x, y)
    } else {
        builder.center()
    };

    let window = builder
        .build()
        .map_err(|e| format!("Failed to open Brinsharp Browser: {}", e))?;

    let app_handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            let _ = app_handle.emit_to("main", "lumina-browser:closed", ());
        }
    });

    Ok(compute_actual_bounds(&window).or(rel_bounds))
}

/// Closes the borderless Lumina Browser modal window if currently open.
#[tauri::command]
pub async fn close_in_app_browser(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(existing) = app.get_webview_window(IN_APP_BROWSER_LABEL) {
        let _ = existing.close();
    }
    Ok(())
}
