//! Transport-independent read model for the synthetic workspace.

use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};

pub const SCHEMA_VERSION: u32 = 1;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub schema_version: u32,
    pub generated_at: u64,
    pub sources: [Source; 3],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub id: &'static str,
    pub label: &'static str,
    pub state: &'static str,
    pub value: f64,
    pub samples: Vec<f64>,
}

pub fn snapshot() -> Snapshot {
    let generated_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let sources = [
        ("primary", "Primary stream", "live", 54.0, 17.0, 0.0),
        ("secondary", "Secondary stream", "live", 34.0, 10.0, 1.3),
        ("bench", "Bench replay", "standby", 19.0, 4.0, 2.1),
    ]
    .map(|(id, label, state, baseline, amplitude, phase)| {
        let samples: Vec<_> = (0..90)
            .map(|index| {
                let t = (generated_at as i64 - 89 + index) as f64;
                let wave = (t * 0.109 + phase).sin() + 0.38 * (t * 0.274 + phase).cos();
                let ripple = (t * 1.723 + phase).sin() * 2.0 + (t * 2.361).cos() * 0.9;
                ((baseline + wave * amplitude + ripple) * 10.0).round() / 10.0
            })
            .collect();
        let value = samples.last().copied().unwrap_or_default();
        Source {
            id,
            label,
            state,
            value,
            samples,
        }
    });
    Snapshot {
        schema_version: SCHEMA_VERSION,
        generated_at,
        sources,
    }
}
