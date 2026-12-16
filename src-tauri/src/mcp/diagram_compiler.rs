//! Native Lumina Draw v2 Diagram Compiler for MCP (`lumina_create_diagram`).
//!
//! Compiles semantic diagram blueprints (nodes, edges, groups, layout, direction)
//! into 100% native `lumina-draw` v2 `.canvas` JSON matching Lumina's TypeScript
//! `diagramSpecCompiler.ts` design language (palette, shapes, Knowledge Cards,
//! Section Frames, smart magnetic bound connectors, and zero-overlap layout).

use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::time::{SystemTime, UNIX_EPOCH};

pub(crate) const MAX_DIAGRAM_NODES: usize = 60;
pub(crate) const MAX_DIAGRAM_EDGES: usize = 100;
const DEFAULT_INK_LIGHT: &str = "#181b20";

#[derive(Clone, Copy)]
struct Palette {
    stroke: &'static str,
    bg: &'static str,
}

fn resolve_palette(raw: Option<&str>, fallback: &str) -> Palette {
    let key = raw
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback.to_string());
    match key.as_str() {
        "blue" => Palette { stroke: "#2563eb", bg: "#dbeafe" },
        "cyan" | "green" => Palette { stroke: "#0f766e", bg: "#ccfbf1" },
        "purple" => Palette { stroke: "#6d28d9", bg: "#ede9fe" },
        "orange" | "yellow" => Palette { stroke: "#d97706", bg: "#fef3c7" },
        "red" | "pink" => Palette { stroke: "#dc2626", bg: "#ffe4e6" },
        "default" => Palette { stroke: DEFAULT_INK_LIGHT, bg: "transparent" },
        _ => Palette { stroke: "#2563eb", bg: "#dbeafe" },
    }
}

const LAYER_COLORS: [&str; 5] = ["blue", "cyan", "purple", "orange", "red"];

struct NodeMeta {
    id: String,
    el_id: String,
    label: String,
    description: Option<String>,
    el_type: &'static str,
    card_kind: Option<&'static str>,
    card_source: Option<String>,
    roundness: &'static str,
    color: Option<String>,
    width: f64,
    height: f64,
    x: f64,
    y: f64,
    rank: usize,
}

struct EdgeInput {
    from: String,
    to: String,
    label: Option<String>,
    color: Option<String>,
    line_style: Option<String>,
    stroke_dash: &'static str,
    bidirectional: bool,
}

fn resolve_shape(
    kind: &str,
    shape: &str,
    has_description: bool,
) -> (&'static str, Option<&'static str>, &'static str, Option<String>) {
    let k = kind.to_ascii_lowercase();
    let s = shape.to_ascii_lowercase();
    if k == "sticky" {
        return ("sticky", None, "round", None);
    }
    if k == "text" {
        return ("text", None, "round", None);
    }
    if s == "diamond" || s == "hexagon" || s == "octagon" {
        return ("diamond", None, "sharp", None);
    }
    if s == "circle" || s == "pill" || s == "cloud" {
        return ("ellipse", None, "round", None);
    }
    if s == "server" || s == "browser" || s == "terminal" || s == "queue" {
        return ("card", Some("code"), "round", Some(s));
    }
    if s == "cylinder" || s == "document" {
        return ("card", Some("metric"), "round", Some(s));
    }
    if has_description && s != "diamond" && s != "circle" {
        return ("card", Some("paper"), "round", None);
    }
    if s == "rectangle" {
        return ("rectangle", None, "sharp", None);
    }
    ("rectangle", None, "round", None)
}

fn compute_dimensions(el_type: &str, label: &str, description: Option<&str>) -> (f64, f64) {
    let clean = if label.trim().is_empty() { "Node" } else { label.trim() };
    let desc = description.map(str::trim).unwrap_or("");
    let len = clean.chars().count() as f64;
    let desc_len = desc.chars().count() as f64;

    match el_type {
        "diamond" => ((len * 8.5 + 84.0).clamp(176.0, 240.0).round(), 108.0),
        "ellipse" => ((len * 8.5 + 68.0).clamp(168.0, 248.0).round(), 74.0),
        "sticky" => {
            let lines = ((len + desc_len) / 26.0).ceil().max(2.0);
            (224.0, (44.0 + lines * 22.0).clamp(118.0, 210.0).round())
        }
        "card" => {
            let w = (len * 8.5 + 56.0).clamp(236.0, 296.0).round();
            let desc_lines = if desc.is_empty() { 0.0 } else { (desc_len / 34.0).ceil().max(1.0) };
            let h = (68.0 + desc_lines * 20.0).clamp(96.0, 188.0).round();
            (w, h)
        }
        "text" => ((len * 9.0 + 24.0).clamp(140.0, 340.0).round(), 36.0),
        _ => {
            let w = (len * 8.5 + 52.0).clamp(176.0, 264.0).round();
            let lines = clean.lines().count().max(1) as f64;
            (w, (36.0 + lines * 24.0).max(66.0).round())
        }
    }
}

fn compute_layered_ranks(node_ids: &[String], edges: &[EdgeInput]) -> HashMap<String, usize> {
    let mut in_deg: HashMap<String, usize> = HashMap::new();
    let mut adj: HashMap<String, Vec<String>> = HashMap::new();
    for id in node_ids {
        in_deg.insert(id.clone(), 0);
        adj.insert(id.clone(), Vec::new());
    }
    for e in edges {
        if e.from == e.to {
            continue;
        }
        if let Some(list) = adj.get_mut(&e.from) {
            if in_deg.contains_key(&e.to) {
                list.push(e.to.clone());
                *in_deg.get_mut(&e.to).unwrap() += 1;
            }
        }
    }

    let mut rank: HashMap<String, usize> = HashMap::new();
    let mut queue: VecDeque<String> = VecDeque::new();
    for id in node_ids {
        if in_deg.get(id).copied().unwrap_or(0) == 0 {
            rank.insert(id.clone(), 0);
            queue.push_back(id.clone());
        }
    }
    if queue.is_empty() {
        if let Some(first) = node_ids.first() {
            rank.insert(first.clone(), 0);
            queue.push_back(first.clone());
        }
    }

    while let Some(u) = queue.pop_front() {
        let r = rank.get(&u).copied().unwrap_or(0);
        if let Some(neighbors) = adj.get(&u) {
            for v in neighbors {
                let next_r = (r + 1).min(node_ids.len());
                let cur = rank.get(v).copied();
                if cur.map(|c| c < next_r).unwrap_or(true) {
                    rank.insert(v.clone(), next_r);
                }
                if let Some(deg) = in_deg.get_mut(v) {
                    *deg = deg.saturating_sub(1);
                    if *deg == 0 {
                        queue.push_back(v.clone());
                    }
                }
            }
        }
    }

    for id in node_ids {
        rank.entry(id.clone()).or_insert(0);
    }
    rank
}

fn perimeter_point(node: &NodeMeta, target_x: f64, target_y: f64, gap: f64) -> (f64, f64) {
    let cx = node.x + node.width / 2.0;
    let cy = node.y + node.height / 2.0;
    let dx = target_x - cx;
    let dy = target_y - cy;
    let hw = (node.width / 2.0).max(1.0);
    let hh = (node.height / 2.0).max(1.0);

    if dx.abs() < 1e-4 && dy.abs() < 1e-4 {
        return (cx + hw + gap, cy);
    }

    let (ix, iy) = match node.el_type {
        "ellipse" => {
            let denom = ((dx / hw).powi(2) + (dy / hh).powi(2)).sqrt().max(1e-4);
            (cx + dx / denom, cy + dy / denom)
        }
        "diamond" => {
            let denom = ((dx.abs() / hw) + (dy.abs() / hh)).max(1e-4);
            (cx + dx / denom, cy + dy / denom)
        }
        _ => {
            let sx = if dx.abs() > 1e-4 { hw / dx.abs() } else { f64::INFINITY };
            let sy = if dy.abs() > 1e-4 { hh / dy.abs() } else { f64::INFINITY };
            let t = sx.min(sy);
            (cx + dx * t, cy + dy * t)
        }
    };

    let len = dx.hypot(dy).max(1e-4);
    ((ix + (dx / len) * gap).round(), (iy + (dy / len) * gap).round())
}

fn build_arrow_points(
    start: (f64, f64),
    end: (f64, f64),
    elbowed: bool,
) -> Vec<Value> {
    let dx = end.0 - start.0;
    let dy = end.1 - start.1;
    if !elbowed || dx.abs() < 8.0 || dy.abs() < 8.0 {
        return vec![
            json!({ "x": 0, "y": 0 }),
            json!({ "x": dx.round(), "y": dy.round() }),
        ];
    }

    if dx.abs() >= dy.abs() {
        let mid_x = (dx / 2.0).round();
        vec![
            json!({ "x": 0, "y": 0 }),
            json!({ "x": mid_x, "y": 0 }),
            json!({ "x": mid_x, "y": dy.round() }),
            json!({ "x": dx.round(), "y": dy.round() }),
        ]
    } else {
        let mid_y = (dy / 2.0).round();
        vec![
            json!({ "x": 0, "y": 0 }),
            json!({ "x": 0, "y": mid_y }),
            json!({ "x": dx.round(), "y": mid_y }),
            json!({ "x": dx.round(), "y": dy.round() }),
        ]
    }
}

fn deterministic_seed(key: &str) -> u64 {
    let mut h: u64 = 2166136261;
    for b in key.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(16777619);
    }
    (h % 2_000_000_000).max(1)
}

/// Compiles a semantic MCP diagram argument object into a native `lumina-draw` v2 JSON value
/// plus `(node_count, edge_count)` summary metrics.
pub(crate) fn compile_lumina_draw_scene(args: &Value) -> Result<(Value, usize, usize), String> {
    let raw_nodes = args
        .get("nodes")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "Missing required 'nodes' array.".to_string())?;
    if raw_nodes.is_empty() {
        return Err("At least one node is required to create a diagram.".to_string());
    }

    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(1_700_000_000_000);

    let title = args
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let layout = args
        .get("layout")
        .and_then(|v| v.as_str())
        .unwrap_or("flowchart");
    let direction = args
        .get("direction")
        .and_then(|v| v.as_str())
        .unwrap_or(if layout == "architecture" || layout == "timeline" {
            "LR"
        } else {
            "TB"
        });

    let mut seen_ids: HashSet<String> = HashSet::new();
    let mut nodes: Vec<NodeMeta> = Vec::new();
    for (idx, item) in raw_nodes.iter().take(MAX_DIAGRAM_NODES).enumerate() {
        let raw_id = item
            .get("id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| format!("node_{}", idx + 1));
        let id = if seen_ids.contains(&raw_id) {
            format!("{}_{}", raw_id, idx + 1)
        } else {
            raw_id
        };
        seen_ids.insert(id.clone());

        let label = item
            .get("label")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&id)
            .to_string();
        let description = item
            .get("description")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);
        let kind = item.get("kind").and_then(|v| v.as_str()).unwrap_or("shape");
        let shape = item.get("shape").and_then(|v| v.as_str()).unwrap_or("");
        let color = item
            .get("color")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let (el_type, card_kind, roundness, card_source) =
            resolve_shape(kind, shape, description.is_some());
        let (width, height) = compute_dimensions(el_type, &label, description.as_deref());

        nodes.push(NodeMeta {
            el_id: format!("el_{id}"),
            id,
            label,
            description,
            el_type,
            card_kind,
            card_source,
            roundness,
            color,
            width,
            height,
            x: 0.0,
            y: 0.0,
            rank: 0,
        });
    }

    let valid_ids: HashSet<String> = nodes.iter().map(|n| n.id.clone()).collect();
    let mut edges: Vec<EdgeInput> = Vec::new();
    if let Some(raw_edges) = args.get("edges").and_then(|v| v.as_array()) {
        for item in raw_edges.iter().take(MAX_DIAGRAM_EDGES) {
            let from = item.get("from").and_then(|v| v.as_str()).unwrap_or("").trim();
            let to = item.get("to").and_then(|v| v.as_str()).unwrap_or("").trim();
            if from.is_empty() || to.is_empty() || from == to {
                continue;
            }
            if !valid_ids.contains(from) || !valid_ids.contains(to) {
                continue;
            }
            let stroke_dash = match item.get("strokeDash").and_then(|v| v.as_str()) {
                Some("dashed") => "dashed",
                Some("dotted") => "dotted",
                _ => "solid",
            };
            edges.push(EdgeInput {
                from: from.to_string(),
                to: to.to_string(),
                label: item
                    .get("label")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToString::to_string),
                color: item
                    .get("color")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty()),
                line_style: item
                    .get("lineStyle")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string()),
                stroke_dash,
                bidirectional: item
                    .get("bidirectional")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false),
            });
        }
    }

    let start_x: f64 = 120.0;
    let start_y: f64 = if title.is_some() { 160.0 } else { 110.0 };

    if layout == "mindmap" && !nodes.is_empty() {
        let center_x = 560.0;
        let center_y = 380.0;
        nodes[0].x = (center_x - nodes[0].width / 2.0).round();
        nodes[0].y = (center_y - nodes[0].height / 2.0).round();
        nodes[0].rank = 0;

        let count = nodes.len().saturating_sub(1).max(1) as f64;
        let radius_x = (220.0 + count * 18.0).clamp(300.0, 460.0);
        let radius_y = (170.0 + count * 14.0).clamp(220.0, 360.0);
        for (i, n) in nodes.iter_mut().skip(1).enumerate() {
            let angle = (i as f64 / count) * std::f64::consts::TAU - std::f64::consts::FRAC_PI_2;
            n.x = (center_x + angle.cos() * radius_x - n.width / 2.0).round();
            n.y = (center_y + angle.sin() * radius_y - n.height / 2.0).round();
            n.rank = (i % 4) + 1;
        }
    } else if layout == "timeline" {
        let mut cursor_x = start_x;
        for (i, n) in nodes.iter_mut().enumerate() {
            n.x = cursor_x.round();
            n.y = (start_y + if i % 2 == 0 { 0.0 } else { 12.0 }).round();
            n.rank = i;
            cursor_x += n.width + 76.0;
        }
    } else {
        let node_ids: Vec<String> = nodes.iter().map(|n| n.id.clone()).collect();
        let ranks = compute_layered_ranks(&node_ids, &edges);
        let mut layers: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
        for (idx, n) in nodes.iter_mut().enumerate() {
            let r = ranks.get(&n.id).copied().unwrap_or(0);
            n.rank = r;
            layers.entry(r).or_default().push(idx);
        }

        let gap_primary = if direction == "LR" { 96.0 } else { 86.0 };
        let gap_cross = if direction == "LR" { 44.0 } else { 52.0 };

        if direction == "LR" {
            let max_col_h = layers
                .values()
                .map(|idxs| {
                    idxs.iter().map(|&i| nodes[i].height).sum::<f64>()
                        + (idxs.len().saturating_sub(1) as f64) * gap_cross
                })
                .fold(120.0_f64, f64::max);

            let mut col_x = start_x;
            for idxs in layers.values() {
                let col_w = idxs.iter().map(|&i| nodes[i].width).fold(0.0_f64, f64::max);
                let col_h = idxs.iter().map(|&i| nodes[i].height).sum::<f64>()
                    + (idxs.len().saturating_sub(1) as f64) * gap_cross;
                let mut row_y = start_y + ((max_col_h - col_h) / 2.0).round();
                for &i in idxs {
                    nodes[i].x = (col_x + (col_w - nodes[i].width) / 2.0).round();
                    nodes[i].y = row_y.round();
                    row_y += nodes[i].height + gap_cross;
                }
                col_x += col_w + gap_primary;
            }
        } else {
            let max_row_w = layers
                .values()
                .map(|idxs| {
                    idxs.iter().map(|&i| nodes[i].width).sum::<f64>()
                        + (idxs.len().saturating_sub(1) as f64) * gap_cross
                })
                .fold(240.0_f64, f64::max);

            let mut row_y = start_y;
            for idxs in layers.values() {
                let row_h = idxs.iter().map(|&i| nodes[i].height).fold(0.0_f64, f64::max);
                let row_w = idxs.iter().map(|&i| nodes[i].width).sum::<f64>()
                    + (idxs.len().saturating_sub(1) as f64) * gap_cross;
                let mut col_x = start_x + ((max_row_w - row_w) / 2.0).round();
                for &i in idxs {
                    nodes[i].x = col_x.round();
                    nodes[i].y = (row_y + (row_h - nodes[i].height) / 2.0).round();
                    col_x += nodes[i].width + gap_cross;
                }
                row_y += row_h + gap_primary;
            }
        }
    }

    let node_by_id: HashMap<&str, &NodeMeta> = nodes.iter().map(|n| (n.id.as_str(), n)).collect();

    // 1. Frames behind nodes
    let mut frame_elements: Vec<Value> = Vec::new();
    let mut min_scene_x = nodes.iter().map(|n| n.x).fold(f64::INFINITY, f64::min);
    let mut min_scene_y = nodes.iter().map(|n| n.y).fold(f64::INFINITY, f64::min);

    if let Some(groups) = args.get("groups").and_then(|v| v.as_array()) {
        for (idx, grp) in groups.iter().enumerate() {
            let member_ids = match grp.get("nodeIds").and_then(|v| v.as_array()) {
                Some(arr) => arr,
                None => continue,
            };
            let members: Vec<&NodeMeta> = member_ids
                .iter()
                .filter_map(|v| v.as_str())
                .filter_map(|id| node_by_id.get(id).copied())
                .collect();
            if members.is_empty() {
                continue;
            }
            let min_x = members.iter().map(|m| m.x).fold(f64::INFINITY, f64::min) - 28.0;
            let min_y = members.iter().map(|m| m.y).fold(f64::INFINITY, f64::min) - 44.0;
            let max_x = members.iter().map(|m| m.x + m.width).fold(f64::NEG_INFINITY, f64::max) + 28.0;
            let max_y = members.iter().map(|m| m.y + m.height).fold(f64::NEG_INFINITY, f64::max) + 26.0;
            min_scene_x = min_scene_x.min(min_x);
            min_scene_y = min_scene_y.min(min_y);

            let gid = grp
                .get("id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .map(str::trim)
                .unwrap_or("group");
            let glabel = grp
                .get("label")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .map(str::trim)
                .unwrap_or(gid);
            let pal = resolve_palette(grp.get("color").and_then(|v| v.as_str()), "default");

            frame_elements.push(json!({
                "id": format!("frame_{}_{}", gid, idx + 1),
                "type": "frame",
                "x": min_x.round(),
                "y": min_y.round(),
                "width": (max_x - min_x).round(),
                "height": (max_y - min_y).round(),
                "angle": 0,
                "seed": deterministic_seed(&format!("frame_{gid}_{idx}")),
                "strokeColor": pal.stroke,
                "backgroundColor": "transparent",
                "fillStyle": "tint",
                "strokeWidth": 1.5,
                "strokeStyle": "dashed",
                "roughness": 0,
                "roundness": "round",
                "opacity": 100,
                "text": glabel,
                "fontFamily": "sans",
                "fontSize": 13,
                "textAlign": "left",
                "updatedAt": now_ms
            }));
        }
    }

    // 2. Optional title element
    let mut elements: Vec<Value> = frame_elements;
    if let Some(t) = title {
        let tx = if min_scene_x.is_finite() { min_scene_x } else { start_x };
        let ty = if min_scene_y.is_finite() { min_scene_y - 56.0 } else { start_y - 56.0 };
        let tw = ((t.chars().count() as f64) * 13.0 + 32.0).clamp(200.0, 540.0).round();
        elements.push(json!({
            "id": "title_1",
            "type": "text",
            "x": tx.round(),
            "y": ty.round(),
            "width": tw,
            "height": 36,
            "angle": 0,
            "seed": deterministic_seed(t),
            "strokeColor": DEFAULT_INK_LIGHT,
            "backgroundColor": "transparent",
            "fillStyle": "tint",
            "strokeWidth": 2,
            "strokeStyle": "solid",
            "roughness": 0,
            "roundness": "round",
            "opacity": 100,
            "text": t,
            "fontFamily": "sans",
            "fontSize": 22,
            "textAlign": "left",
            "updatedAt": now_ms
        }));
    }

    // 3. Node elements
    for n in &nodes {
        let default_color = LAYER_COLORS[n.rank % LAYER_COLORS.len()];
        let pal = resolve_palette(n.color.as_deref(), default_color);
        let stroke = if n.el_type == "sticky" { "#d97706" } else { pal.stroke };
        let bg = if n.el_type == "sticky" {
            "#fef3c7"
        } else if n.el_type == "card" || n.el_type == "text" {
            "transparent"
        } else {
            pal.bg
        };
        let text = if n.el_type == "card" {
            n.description.clone().unwrap_or_default()
        } else if let Some(ref d) = n.description {
            format!("{}\n{}", n.label, d)
        } else {
            n.label.clone()
        };
        let font_size = match n.el_type {
            "card" => 14,
            "diamond" => 15,
            _ => 16,
        };
        let text_align = if n.el_type == "card" || n.el_type == "sticky" {
            "left"
        } else {
            "center"
        };

        let mut obj = json!({
            "id": n.el_id,
            "type": n.el_type,
            "x": n.x.round(),
            "y": n.y.round(),
            "width": n.width.round(),
            "height": n.height.round(),
            "angle": 0,
            "seed": deterministic_seed(&n.id),
            "strokeColor": stroke,
            "backgroundColor": bg,
            "fillStyle": "tint",
            "strokeWidth": if n.el_type == "card" { 1.5 } else { 2.0 },
            "strokeStyle": "solid",
            "roughness": 0,
            "roundness": n.roundness,
            "opacity": 100,
            "text": text,
            "fontFamily": "sans",
            "fontSize": font_size,
            "textAlign": text_align,
            "updatedAt": now_ms
        });

        if n.el_type == "card" {
            if let Some(map) = obj.as_object_mut() {
                map.insert("cardTitle".to_string(), json!(n.label));
                map.insert("cardKind".to_string(), json!(n.card_kind.unwrap_or("paper")));
                if let Some(ref src) = n.card_source {
                    map.insert("cardSource".to_string(), json!(src));
                }
            }
        }
        elements.push(obj);
    }

    // 4. Smart bound arrows
    let mut edge_count = 0usize;
    for (idx, e) in edges.iter().enumerate() {
        let (Some(from_node), Some(to_node)) = (node_by_id.get(e.from.as_str()), node_by_id.get(e.to.as_str())) else {
            continue;
        };
        let start = perimeter_point(
            from_node,
            to_node.x + to_node.width / 2.0,
            to_node.y + to_node.height / 2.0,
            6.0,
        );
        let end = perimeter_point(
            to_node,
            from_node.x + from_node.width / 2.0,
            from_node.y + from_node.height / 2.0,
            6.0,
        );
        let elbowed = e.line_style.as_deref() == Some("step")
            || (layout == "architecture" && e.line_style.as_deref() != Some("straight"));
        let pts = build_arrow_points(start, end, elbowed);
        let pal = resolve_palette(e.color.as_deref(), "default");

        let mut arrow = json!({
            "id": format!("edge_{}", idx + 1),
            "type": "arrow",
            "x": start.0,
            "y": start.1,
            "width": (end.0 - start.0).abs().max(1.0),
            "height": (end.1 - start.1).abs().max(1.0),
            "angle": 0,
            "seed": deterministic_seed(&format!("edge_{}_{}_{}", e.from, e.to, idx)),
            "strokeColor": pal.stroke,
            "backgroundColor": "transparent",
            "fillStyle": "tint",
            "strokeWidth": 2,
            "strokeStyle": e.stroke_dash,
            "roughness": 0,
            "roundness": "round",
            "opacity": 100,
            "points": pts,
            "startArrowhead": if e.bidirectional { "arrow" } else { "none" },
            "endArrowhead": "arrow",
            "elbowed": elbowed,
            "startBinding": { "elementId": from_node.el_id, "focus": 0, "gap": 6 },
            "endBinding": { "elementId": to_node.el_id, "focus": 0, "gap": 6 },
            "fontFamily": "sans",
            "fontSize": 13,
            "textAlign": "center",
            "updatedAt": now_ms
        });
        if let Some(ref lbl) = e.label {
            if let Some(map) = arrow.as_object_mut() {
                map.insert("text".to_string(), json!(lbl));
            }
        }
        elements.push(arrow);
        edge_count += 1;
    }

    let scene = json!({
        "type": "lumina-draw",
        "version": 2,
        "elements": elements,
        "gridEnabled": true,
        "snapToGrid": false,
        "gridStyle": "dots"
    });

    Ok((scene, nodes.len(), edge_count))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compiles_native_lumina_draw_v2_scene_with_frames_and_bound_arrows() {
        let args = json!({
            "title": "Hybrid RAG",
            "layout": "architecture",
            "direction": "LR",
            "groups": [
                { "id": "retrieval", "label": "Retrieval Layer", "color": "cyan", "nodeIds": ["bm25", "vec"] }
            ],
            "nodes": [
                { "id": "q", "label": "User Query", "shape": "pill", "color": "blue" },
                { "id": "bm25", "label": "BM25 Search", "shape": "server", "description": "Lexical index" },
                { "id": "vec", "label": "Vector DB", "shape": "cylinder", "description": "Dense embeddings" },
                { "id": "rrf", "label": "RRF Fusion", "shape": "diamond", "color": "orange" }
            ],
            "edges": [
                { "from": "q", "to": "bm25", "label": "tokens" },
                { "from": "q", "to": "vec", "label": "embed" },
                { "from": "bm25", "to": "rrf" },
                { "from": "vec", "to": "rrf", "strokeDash": "dashed" }
            ]
        });

        let (scene, node_count, edge_count) = compile_lumina_draw_scene(&args).unwrap();
        assert_eq!(scene["type"], "lumina-draw");
        assert_eq!(scene["version"], 2);
        assert_eq!(node_count, 4);
        assert_eq!(edge_count, 4);

        let elements = scene["elements"].as_array().unwrap();
        // 1 frame + 1 title + 4 nodes + 4 arrows = 10 elements
        assert_eq!(elements.len(), 10);
        assert_eq!(elements[0]["type"], "frame");
        assert_eq!(elements[1]["type"], "text");
        assert_eq!(elements[1]["text"], "Hybrid RAG");

        let arrows: Vec<&Value> = elements.iter().filter(|e| e["type"] == "arrow").collect();
        assert_eq!(arrows.len(), 4);
        for a in arrows {
            assert_eq!(a["elbowed"], true);
            assert!(a["startBinding"]["elementId"].as_str().unwrap().starts_with("el_"));
            assert!(a["endBinding"]["elementId"].as_str().unwrap().starts_with("el_"));
        }
    }
}
