use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct GraphNode {
    pub id: String,
    pub label: String,
    pub val: u32,
    pub color: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct GraphLink {
    pub source: String,
    pub target: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct GraphData {
    pub nodes: Vec<GraphNode>,
    pub links: Vec<GraphLink>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct NoteInput {
    pub id: String,
    pub title: String,
    pub wikilinks: Vec<String>,
}

/// Compute complete 2D/3D graph data from notes in < 1ms
pub fn build_graph_data_impl(notes: &[NoteInput]) -> GraphData {
    let mut title_to_id: HashMap<String, String> = HashMap::with_capacity(notes.len());
    for n in notes {
        title_to_id.insert(n.title.to_lowercase(), n.id.clone());
        // Also map title without extension
        if let Some(pos) = n.title.rfind('.') {
            title_to_id.insert(n.title[..pos].to_lowercase(), n.id.clone());
        }
    }

    let mut link_counts: HashMap<String, u32> = HashMap::with_capacity(notes.len());
    let mut links: Vec<GraphLink> = Vec::new();
    let mut seen_pairs: HashSet<(String, String)> = HashSet::new();

    for n in notes {
        for target_title in &n.wikilinks {
            let trimmed = target_title.trim();
            if trimmed.is_empty() {
                continue;
            }
            let key = trimmed.to_lowercase();
            if let Some(target_id) = title_to_id.get(&key) {
                if target_id != &n.id {
                    let pair = (n.id.clone(), target_id.clone());
                    if !seen_pairs.contains(&pair) {
                        seen_pairs.insert(pair);
                        links.push(GraphLink {
                            source: n.id.clone(),
                            target: target_id.clone(),
                        });
                        *link_counts.entry(n.id.clone()).or_insert(1) += 1;
                        *link_counts.entry(target_id.clone()).or_insert(1) += 1;
                    }
                }
            }
        }
    }

    let nodes = notes
        .iter()
        .map(|n| {
            let val = *link_counts.get(&n.id).unwrap_or(&1);
            GraphNode {
                id: n.id.clone(),
                label: n.title.clone(),
                val,
                color: None,
            }
        })
        .collect();

    GraphData { nodes, links }
}

/// Extended graph input with tags & mentions for parity with the frontend graph builder.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct RichNoteInput {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub wikilinks: Vec<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub mentions: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct RichGraphNode {
    pub id: String,
    pub label: String,
    pub group: String,
    pub val: f32,
    pub snippet_id: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct RichGraphLink {
    pub source: String,
    pub target: String,
    pub value: f32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct RichGraphData {
    pub nodes: Vec<RichGraphNode>,
    pub links: Vec<RichGraphLink>,
}

/// Full-parity Rust graph builder supporting ghost nodes, case-insensitive deduplicated
/// `#tag` and `@mention` nodes, empty-target skipping, self-link skipping, and edge dedup.
/// Nodes are keyed by canonical `note.id` so duplicate titles never collide.
pub fn build_rich_graph_data_impl(notes: &[RichNoteInput]) -> RichGraphData {
    let mut nodes: Vec<RichGraphNode> = Vec::with_capacity(notes.len());
    let mut node_index: HashMap<String, usize> = HashMap::with_capacity(notes.len());
    let mut title_to_id: HashMap<String, String> = HashMap::with_capacity(notes.len());
    let mut entity_lower_to_id: HashMap<String, String> = HashMap::new();

    for n in notes {
        if node_index.contains_key(&n.id) {
            continue;
        }
        let idx = nodes.len();
        nodes.push(RichGraphNode {
            id: n.id.clone(),
            label: n.title.clone(),
            group: "note".to_string(),
            val: 1.0,
            snippet_id: Some(n.id.clone()),
        });
        node_index.insert(n.id.clone(), idx);

        let lower_title = n.title.trim().to_lowercase();
        if !lower_title.is_empty() {
            title_to_id.entry(lower_title.clone()).or_insert_with(|| n.id.clone());
            if let Some(pos) = lower_title.rfind('.') {
                let stem = lower_title[..pos].to_string();
                if !stem.is_empty() {
                    title_to_id.entry(stem).or_insert_with(|| n.id.clone());
                }
            }
        }
    }

    let mut links: Vec<RichGraphLink> = Vec::new();
    let mut seen_pairs: HashSet<(String, String)> = HashSet::new();

    let push_link = |links: &mut Vec<RichGraphLink>,
                     seen: &mut HashSet<(String, String)>,
                     src: &str,
                     tgt: &str,
                     value: f32| {
        if src.is_empty() || tgt.is_empty() || src == tgt {
            return;
        }
        let pair = (src.to_string(), tgt.to_string());
        if seen.insert(pair) {
            links.push(RichGraphLink {
                source: src.to_string(),
                target: tgt.to_string(),
                value,
            });
        }
    };

    for n in notes {
        for raw_target in &n.wikilinks {
            let trimmed = raw_target.trim();
            if trimmed.is_empty() {
                continue;
            }
            let key = trimmed.to_lowercase();
            let target_id = if let Some(existing_id) = title_to_id.get(&key) {
                existing_id.clone()
            } else {
                let ghost_id = format!("ghost:{key}");
                if !node_index.contains_key(&ghost_id) {
                    let idx = nodes.len();
                    nodes.push(RichGraphNode {
                        id: ghost_id.clone(),
                        label: trimmed.to_string(),
                        group: "ghost".to_string(),
                        val: 0.5,
                        snippet_id: None,
                    });
                    node_index.insert(ghost_id.clone(), idx);
                }
                ghost_id
            };
            push_link(&mut links, &mut seen_pairs, &n.id, &target_id, 1.0);
        }

        for raw_tag in &n.tags {
            let trimmed = raw_tag.trim();
            if trimmed.is_empty() {
                continue;
            }
            let formatted = if trimmed.starts_with('#') {
                trimmed.to_string()
            } else {
                format!("#{trimmed}")
            };
            let lower = formatted.to_lowercase();
            let tag_id = entity_lower_to_id
                .entry(lower)
                .or_insert_with(|| {
                    let idx = nodes.len();
                    nodes.push(RichGraphNode {
                        id: formatted.clone(),
                        label: formatted.clone(),
                        group: "tag".to_string(),
                        val: 1.0,
                        snippet_id: None,
                    });
                    node_index.insert(formatted.clone(), idx);
                    formatted.clone()
                })
                .clone();
            push_link(&mut links, &mut seen_pairs, &n.id, &tag_id, 0.5);
        }

        for raw_mention in &n.mentions {
            let trimmed = raw_mention.trim();
            if trimmed.is_empty() {
                continue;
            }
            let formatted = if trimmed.starts_with('@') {
                trimmed.to_string()
            } else {
                format!("@{trimmed}")
            };
            let lower = formatted.to_lowercase();
            let mention_id = entity_lower_to_id
                .entry(lower)
                .or_insert_with(|| {
                    let idx = nodes.len();
                    nodes.push(RichGraphNode {
                        id: formatted.clone(),
                        label: formatted.clone(),
                        group: "mention".to_string(),
                        val: 1.0,
                        snippet_id: None,
                    });
                    node_index.insert(formatted.clone(), idx);
                    formatted.clone()
                })
                .clone();
            push_link(&mut links, &mut seen_pairs, &n.id, &mention_id, 0.5);
        }
    }

    for link in &links {
        if let Some(&idx) = node_index.get(&link.source) {
            nodes[idx].val = (nodes[idx].val + 0.5).min(8.0);
        }
        if let Some(&idx) = node_index.get(&link.target) {
            nodes[idx].val = (nodes[idx].val + 0.5).min(8.0);
        }
    }

    RichGraphData { nodes, links }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rich_graph_dedups_entities_and_preserves_duplicate_titles() {
        let notes = vec![
            RichNoteInput {
                id: "n1".to_string(),
                title: "Notes".to_string(),
                wikilinks: vec!["  ".to_string(), "Missing Idea".to_string()],
                tags: vec!["Rust".to_string(), "#rust".to_string()],
                mentions: vec!["@Alice".to_string()],
            },
            RichNoteInput {
                id: "n2".to_string(),
                title: "Notes".to_string(),
                wikilinks: vec!["missing idea".to_string()],
                tags: vec!["#RUST".to_string()],
                mentions: vec!["alice".to_string()],
            },
        ];

        let graph = build_rich_graph_data_impl(&notes);
        assert_eq!(graph.nodes.iter().filter(|n| n.group == "note").count(), 2);
        assert_eq!(graph.nodes.iter().filter(|n| n.group == "ghost").count(), 1);
        assert_eq!(graph.nodes.iter().filter(|n| n.group == "tag").count(), 1);
        assert_eq!(graph.nodes.iter().filter(|n| n.group == "mention").count(), 1);
        assert_eq!(graph.links.len(), 6);
    }
}
