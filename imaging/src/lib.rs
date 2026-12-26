//! Local DICOM workstation. HTTP, the DOM and persistence stay outside this crate.
mod analysis;
mod anatomy;
mod cine;
mod compressed;
mod decode;
mod fusion;
mod lut;
mod mesh;
mod modality;
mod phantom;
mod render;
mod review;
mod study;
mod surface;
mod tables;

use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

type V3 = [f32; 3];
fn dot(a: V3, b: V3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn direction(a: V3) -> String {
    let mut axes = [0, 1, 2];
    axes.sort_by(|i, j| a[*j].abs().total_cmp(&a[*i].abs()));
    axes.into_iter()
        .filter(|&i| a[i].abs() >= 0.1)
        .map(|i| {
            if a[i] > 0. {
                ['L', 'P', 'H'][i]
            } else {
                ['R', 'A', 'F'][i]
            }
        })
        .collect()
}
pub(crate) struct Slice {
    padding: Option<Vec<bool>>,
    sop: String,
    instance: i32,
    origin: Option<V3>,
    pixels: Vec<f32>,
    rgb: Option<Vec<u8>>,
}
impl Slice {
    fn padded(&self, k: usize) -> bool {
        self.padding.as_ref().is_some_and(|m| m[k])
    }
}
struct Series {
    study: study::Study,
    key: String,
    kind: String,
    label: String,
    tags: BTreeMap<String, String>,
    dims: [usize; 3],
    spacing: V3,
    calibrated: bool,
    axes: [V3; 3],
    stack: bool,
    window: [f32; 2],
    inverse: bool,
    slices: Vec<Slice>,
    multi: bool,
}

impl Series {
    fn finalize(&mut self) {
        if self.study.video.is_some() {
            return;
        }
        self.dims[2] = self.slices.len();
        self.stack = false;
        if self.study.scout || self.projection() || (self.multi && !self.study.spatial_frames) {
            return;
        }
        let n = self.axes[2];
        if !self.slices.iter().all(|s| s.origin.is_some()) || dot(n, n) < 0.99 {
            self.slices.sort_by_key(|s| s.instance);
            return;
        }
        if self.multi {
            let mut projected: Vec<_> = self
                .slices
                .iter()
                .map(|f| dot(f.origin.unwrap(), n))
                .collect();
            projected.sort_by(f32::total_cmp);
            // Repeated positions can be different phases. Do not interleave time frames.
            if projected.windows(2).any(|p| p[1] - p[0] < 0.001) {
                return;
            }
        }
        self.slices
            .sort_by(|a, b| dot(a.origin.unwrap(), n).total_cmp(&dot(b.origin.unwrap(), n)));
        if !self.calibrated || self.slices.len() < 2 || self.slices[0].rgb.is_some() {
            return;
        }
        let delta = |a: &Slice, b: &Slice| -> V3 {
            std::array::from_fn(|i| b.origin.unwrap()[i] - a.origin.unwrap()[i])
        };
        let dz = dot(n, delta(&self.slices[0], &self.slices[1]));
        if dz > 0.001
            && dz < 1000.
            && self.slices.windows(2).all(|s| {
                let d = delta(&s[0], &s[1]);
                (dot(n, d) - dz).abs() <= 0.01_f32.max(dz * 0.01)
                    && dot(d, self.axes[0]).abs() < 0.02
                    && dot(d, self.axes[1]).abs() < 0.02
            })
        {
            self.spacing[2] = dz;
            self.stack = true;
        }
    }

    fn meta(&self) -> Value {
        let labels = self.axes.map(|a| [direction(a.map(|v| -v)), direction(a)]);
        json!({"dims":self.dims,"spacing":self.spacing,"window":self.window,"label":self.label,
            "modality":self.kind,"stack":self.stack,"calibrated":self.calibrated,"axes":labels,
            "tags":self.tags,"color":self.study.video.is_some()||self.slices[0].rgb.is_some(),"inverse":self.inverse})
    }

    #[inline]
    fn at(&self, x: usize, y: usize, z: usize) -> f32 {
        self.slices[z].pixels[y * self.dims[0] + x]
    }
    fn plane(&self, plane: &str) -> Result<[usize; 3], String> {
        match plane {
            "axial" => Ok([0, 1, 2]),
            "coronal" if self.stack => Ok([0, 2, 1]),
            "sagittal" if self.stack => Ok([1, 2, 0]),
            _ => Err("geometry".into()),
        }
    }
    fn measure(
        &self,
        plane: &str,
        index: usize,
        points: &[[f32; 2]],
        mode: &str,
        paired: Option<&fusion::Fusion>,
    ) -> Result<Value, String> {
        let [u, v, w] = self.plane(plane)?;
        if index >= self.dims[w]
            || points.is_empty()
            || points.len() > 3
            || points.iter().any(|p| {
                p[0] < 0. || p[1] < 0. || p[0] >= self.dims[u] as f32 || p[1] >= self.dims[v] as f32
            })
        {
            return Err("point".into());
        }
        let [x, y] = points[0];
        let pixel = |a: usize, b: usize| self.slice_value(plane, index, a, b);
        let mut result =
            json!({"value":pixel(x as usize,y as usize),"unit":if self.calibrated{"mm"}else{"px"}});
        if points.len() > 1 {
            let [dx, dy] = if self.calibrated {
                [self.spacing[u], self.spacing[v]]
            } else {
                [1., 1.]
            };
            let vec = |p: [f32; 2]| [(p[0] - points[1][0]) * dx, (p[1] - points[1][1]) * dy, 0.];
            let a = vec(points[0]);
            let r = dot(a, a).sqrt();
            result["length"] = json!(r);
            if points.len() == 3 {
                let b = vec(points[2]);
                let denom = r * dot(b, b).sqrt();
                if denom <= 0. {
                    return Err("point".into());
                }
                result["angle"] = json!((dot(a, b) / denom).clamp(-1., 1.).acos().to_degrees());
            }
            if mode == "circle" {
                let mut values = Stats::default();
                let mut samples = Stats::default();
                let span = |mid: f32, step: f32, n: usize| {
                    ((mid - r / step).floor() as usize)
                        ..((mid + r / step).ceil() as usize).saturating_add(1).min(n)
                };
                for j in span(y, dy, self.dims[v]) {
                    for i in span(x, dx, self.dims[u]) {
                        if ((i as f32 - x) * dx).powi(2) + ((j as f32 - y) * dy).powi(2) <= r * r {
                            values.add(pixel(i, j));
                            if let Some(value) =
                                paired.and_then(|f| f.sample(self.coordinate(plane, index, i, j)))
                            {
                                samples.add(value);
                            }
                        }
                    }
                }
                result["roi"] = values.result();
                if paired.is_some() {
                    result["pairedRoi"] = if samples.n > 0 {
                        samples.result()
                    } else {
                        Value::Null
                    };
                }
            }
        }
        Ok(result)
    }
}

#[derive(Default)]
struct Stats {
    n: usize,
    sum: f64,
    min: f32,
    max: f32,
    squares: f64,
    bins: [usize; 7],
}
impl Stats {
    fn add(&mut self, v: f32) {
        if self.n == 0 {
            self.min = v;
            self.max = v;
        }
        self.n += 1;
        self.sum += v as f64;
        self.squares += (v as f64).powi(2);
        self.min = self.min.min(v);
        self.max = self.max.max(v);
        self.bins[[-1000., -500., -100., 100., 300., 1000.].partition_point(|x| *x <= v)] += 1;
    }
    fn result(&self) -> Value {
        let mean = self.sum / self.n.max(1) as f64;
        json!({"count":self.n,"min":self.min,"max":self.max,"mean":mean,"sd":(self.squares/self.n.max(1) as f64-mean*mean).max(0.).sqrt(),"bins":self.bins})
    }
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Command {
    op: String,
    region: Option<review::Region>,
    segmented: bool,
    voi: Option<modality::Voi>,
    peer: Option<usize>,
    blend: f32,
    floor: f32,
    ceiling: f32,
    hot: bool,
    radius: usize,
    projection: String,
    sharpen: f32,
    expected: Option<[String; 3]>,
    series: usize,
    plane: String,
    index: usize,
    center: f32,
    width: f32,
    invert: bool,
    color_adjust: Option<[f32; 3]>,
    yaw: f32,
    pitch: f32,
    size: usize,
    threshold: f32,
    upper: f32,
    mask: bool,
    opacity: f32,
    start: usize,
    end: Option<usize>,
    smooth: u8,
    stride: usize,
    wire: bool,
    light: Option<f32>,
    clip: Option<[usize; 2]>,
    mode: String,
    points: Vec<[f32; 2]>,
}

#[derive(Default)]
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct Imaging {
    series: Vec<Series>,
    pending: Option<Box<Imaging>>,
    voxels: usize,
    skipped: usize,
    ready: bool,
    mesh: Option<mesh::Mesh>,
    derived: BTreeMap<usize, Series>,
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Imaging {
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new() -> Self {
        Self::default()
    }
    pub fn execute(&mut self, command: &str, bytes: &[u8]) -> Result<Vec<u8>, String> {
        let mut cmd: Command = serde_json::from_str(command).map_err(|_| "command")?;
        let value = match cmd.op.as_str() {
            "anatomy" => return anatomy::assemble(bytes),
            "clear" => {
                *self = Self::default();
                Value::Null
            }
            "demo" | "modalities" => {
                *self = Self::default();
                self.series = if cmd.op == "modalities" {
                    phantom::modalities()
                } else {
                    vec![phantom::thorax(false), phantom::thorax(true)]
                };
                self.voxels = self
                    .series
                    .iter()
                    .map(|s| s.dims.iter().product::<usize>())
                    .sum();
                self.catalog()?
            }
            "add" => {
                if self.ready {
                    return Err("clear_first".into());
                }
                self.add(bytes, cmd.expected.as_ref())?;
                Value::Null
            }
            "history_begin" if self.ready => {
                self.pending = Some(Box::new(Self {
                    voxels: self.voxels,
                    ..Self::default()
                }));
                Value::Null
            }
            "history_add" => {
                self.pending
                    .as_mut()
                    .ok_or("empty")?
                    .add(bytes, cmd.expected.as_ref())?;
                Value::Null
            }
            "history_cancel" => {
                self.pending = None;
                Value::Null
            }
            "history_commit" => self.commit_history()?,
            "catalog" => self.catalog()?,
            _ => {
                if !self.ready {
                    return Err("empty".into());
                }
                let s = self.series.get(cmd.series).ok_or("series")?;
                if let Some(bytes) = &s.study.video {
                    return if cmd.op == "video" {
                        Ok(bytes.clone())
                    } else {
                        Err("video".into())
                    };
                }
                cmd.voi.get_or_insert_with(|| s.voi());
                if cmd.voi == Some(modality::Voi::Table) && s.study.voi_lut.is_none() {
                    return Err("lut".into());
                }
                let end = cmd.end.unwrap_or(s.dims[2] - 1);
                if cmd.start > end || end >= s.dims[2] || cmd.threshold > cmd.upper {
                    return Err("range".into());
                }
                match cmd.op.as_str() {
                    "auto_window" => return Ok(s.auto_window(cmd.index)?.to_string().into_bytes()),
                    "render"
                        if matches!(cmd.plane.as_str(), "axial" | "coronal" | "sagittal")
                            && (cmd.peer.is_some()
                                || cmd.radius > 0
                                || cmd.hot
                                || cmd.sharpen > 0.) =>
                    {
                        if cmd.segmented || cmd.mask {
                            return Err("overlay".into());
                        }
                        let other = cmd
                            .peer
                            .map(|i| self.series.get(i).ok_or("series"))
                            .transpose()?;
                        return s.display(&cmd, other);
                    }
                    "measure" if cmd.peer.is_some() => {
                        let other = self.series.get(cmd.peer.unwrap()).ok_or("series")?;
                        let transform = s.transform(other)?;
                        let mut m = s.measure(
                            &cmd.plane,
                            cmd.index,
                            &cmd.points,
                            &cmd.mode,
                            Some(&transform),
                        )?;
                        let [x, y] = cmd.points[0];
                        let p = s.coordinate(&cmd.plane, cmd.index, x as usize, y as usize);
                        m["pairedValue"] = json!(transform.sample(p));
                        m["pairedUnit"] = json!(other.unit());
                        return Ok(m.to_string().into_bytes());
                    }
                    "profile" => return Ok(s.profile(&cmd)?.to_string().into_bytes()),
                    "review" => return s.review(&cmd),
                    "roi3d" | "roi_stl" => return s.focus(&cmd),
                    _ => {}
                }
                if cmd.op == "hu" {
                    let slice = s.slices.get(cmd.index).ok_or("slice")?;
                    return Ok(slice.pixels.iter().flat_map(|v| v.to_le_bytes()).collect());
                }
                if cmd.op == "segment" {
                    self.store_segment(cmd.series, bytes)?;
                    return Ok(b"null".to_vec());
                }
                if cmd.op == "clear_segment" {
                    self.derived.remove(&cmd.series);
                    self.mesh = None;
                    return Ok(b"null".to_vec());
                }
                let derived = if cmd.segmented || cmd.op == "segment_bytes" {
                    Some(self.derived.get(&cmd.series).ok_or("mask")?)
                } else {
                    None
                };
                if cmd.op == "segment_bytes" {
                    let mask = derived.ok_or("mask")?;
                    return Ok(mask.slices[cmd.start..=end]
                        .iter()
                        .flat_map(|frame| frame.pixels.iter().map(|v| *v as u8))
                        .collect());
                }
                if let Some(mask) = derived {
                    if cmd.op == "render"
                        && matches!(cmd.plane.as_str(), "axial" | "coronal" | "sagittal")
                    {
                        return s.overlay(mask, &cmd, end);
                    }
                }
                let s =
                    if let Some(mask) = derived.filter(|_| cmd.op == "stl" || cmd.op == "render") {
                        cmd.threshold = 0.5;
                        cmd.upper = 1.5;
                        cmd.center = 1.;
                        cmd.width = 2.;
                        mask
                    } else {
                        s
                    };
                if cmd.op == "stl" || (cmd.op == "render" && cmd.plane == "mesh") {
                    let key = mesh::Key::from_command(&cmd, end)?;
                    if self.mesh.as_ref().map(|m| &m.key) != Some(&key) {
                        self.mesh = None;
                        self.mesh = Some(s.surface(key)?);
                    }
                    let mesh = self.mesh.as_ref().unwrap();
                    return if cmd.op == "stl" {
                        Ok(mesh.stl())
                    } else {
                        mesh.render(s, &cmd)
                    };
                }
                match cmd.op.as_str() {
                    "render" => return s.render(&cmd, end),
                    "measure" => s.measure(&cmd.plane, cmd.index, &cmd.points, &cmd.mode, None)?,
                    "stats" => {
                        let mut stats = Stats::default();
                        for z in cmd.start..=end {
                            for (i, &v) in s.slices[z].pixels.iter().enumerate() {
                                if derived.map_or_else(
                                    || !cmd.mask || (cmd.threshold..=cmd.upper).contains(&v),
                                    |m| m.slices[z].pixels[i] > 0.,
                                ) {
                                    stats.add(v)
                                }
                            }
                        }
                        let mut result = stats.result();
                        if s.stack {
                            result["ml"] = json!(
                                stats.n as f64 * s.spacing.iter().product::<f32>() as f64 / 1000.
                            );
                        }
                        result
                    }
                    _ => return Err("command".into()),
                }
            }
        };
        Ok(value.to_string().into_bytes())
    }
}
impl Imaging {
    fn catalog(&mut self) -> Result<Value, String> {
        if self.series.is_empty() {
            return Err("unsupported".into());
        }
        for s in &mut self.series {
            s.finalize()
        }
        self.ready = true;
        Ok(self.describe())
    }
}
