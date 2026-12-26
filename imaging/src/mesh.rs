use super::*;
use std::collections::HashMap;

#[derive(PartialEq)]
pub(super) struct Key {
    series: usize,
    segmented: bool,
    pub start: usize,
    pub end: usize,
    pub threshold: f32,
    pub upper: f32,
    pub smooth: u8,
    pub stride: usize,
}
impl Key {
    pub fn from_command(c: &Command, end: usize) -> Result<Self, String> {
        if c.stride > 4 || c.smooth > 5 {
            return Err("range".into());
        }
        Ok(Self {
            series: c.series,
            segmented: c.segmented,
            start: c.start,
            end,
            threshold: c.threshold,
            upper: c.upper,
            smooth: c.smooth,
            stride: c.stride.max(1),
        })
    }
}
type Face = [V3; 3];
pub(super) struct Mesh {
    pub key: Key,
    faces: Vec<Face>,
}
fn sub(a: V3, b: V3) -> V3 {
    std::array::from_fn(|k| a[k] - b[k])
}
fn normal([a, b, c]: Face) -> V3 {
    let n = cross(sub(b, a), sub(c, a));
    let l = dot(n, n).sqrt().max(1e-10);
    n.map(|x| x / l)
}
impl Mesh {
    pub fn new(key: Key, mut faces: Vec<Face>) -> Self {
        // Weld shared corners to 0.1 micron precision for Laplacian smoothing.
        if key.smooth > 0 {
            let mut ids = HashMap::new();
            let mut points = Vec::new();
            let mut indices = Vec::with_capacity(faces.len());
            for f in &faces {
                indices.push(f.map(|p| {
                    *ids.entry(p.map(|v| (v * 10000.).round() as i64))
                        .or_insert_with(|| {
                            points.push(p);
                            points.len() - 1
                        })
                }))
            }
            drop(ids);
            let mut sums = vec![[0.; 4]; points.len()];
            for _ in 0..key.smooth {
                sums.fill([0.; 4]);
                for face in &indices {
                    for i in 0..3 {
                        let sum = &mut sums[face[i]];
                        for k in 0..3 {
                            sum[k] += points[face[(i + 1) % 3]][k] + points[face[(i + 2) % 3]][k]
                        }
                        sum[3] += 2.;
                    }
                }
                for (p, total) in points.iter_mut().zip(&sums) {
                    for k in 0..3 {
                        p[k] += 0.4 * (total[k] / total[3] - p[k]);
                    }
                }
            }
            for (f, ids) in faces.iter_mut().zip(indices) {
                *f = ids.map(|id| points[id]);
            }
        }
        Self { key, faces }
    }
    pub fn stl(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(84 + 50 * self.faces.len());
        out.resize(80, 0);
        out.extend((self.faces.len() as u32).to_le_bytes());
        for &face in &self.faces {
            for v in normal(face).into_iter().chain(face.into_iter().flatten()) {
                out.extend(v.to_le_bytes());
            }
            out.extend([0, 0])
        }
        out
    }
    // Orthographic z-buffer. Keep clipping and lighting independent of mesh extraction.
    pub fn render(&self, s: &Series, c: &Command) -> Result<Vec<u8>, String> {
        let n = c.size;
        if !(64..=1024).contains(&n) {
            return Err("size".into());
        }
        let mut depth = vec![f32::INFINITY; n * n];
        let mut out = vec![0; n * n * 4];
        let size: V3 = std::array::from_fn(|k| s.dims[k] as f32 * s.spacing[k]);
        let center: V3 = std::array::from_fn(|k| (size[k] - s.spacing[k]) * 0.5);
        let scale = n as f32 / (dot(size, size).sqrt() * 0.79);
        let (sin, cos) = c.yaw.to_radians().sin_cos();
        let (sp, cp) = c.pitch.to_radians().sin_cos();
        let view = [sin * cp, cos * cp, -sp];
        let right = [cos, -sin, 0.];
        let down = cross(view, right);
        let project = |p: V3| {
            let p = sub(p, center);
            [
                n as f32 * 0.5 + scale * dot(p, right),
                n as f32 * 0.5 + scale * dot(p, down),
                dot(p, view),
            ]
        };
        let clip = if let Some([axis, percent]) = c.clip {
            if axis > 2 || percent > 100 {
                return Err("range".into());
            }
            Some((axis, percent as f32 * 0.01 * size[axis]))
        } else {
            None
        };
        for &face in &self.faces {
            let [p, q, r] = face.map(project);
            let a = sub(q, p);
            let b = sub(r, p);
            let det = a[0] * b[1] - a[1] * b[0];
            if det.abs() < 1e-6 {
                continue;
            }
            let bounds = |i: usize| {
                p[i].min(q[i]).min(r[i]) as usize..(p[i].max(q[i]).max(r[i]).ceil() as usize).min(n)
            };
            let norm = normal(face);
            let shade = (0.22
                + 0.78
                    * (dot(norm, view) * 0.8 + dot(norm, down) * 0.45 + dot(norm, right) * 0.27)
                        .abs())
                * c.light.unwrap_or(1.);
            for y in bounds(1) {
                for x in bounds(0) {
                    let dx = x as f32 + 0.5 - p[0];
                    let dy = y as f32 + 0.5 - p[1];
                    let u = (dx * b[1] - dy * b[0]) / det;
                    let v = (dy * a[0] - dx * a[1]) / det;
                    let w = 1. - u - v;
                    if u.min(v).min(w) < -0.0001 {
                        continue;
                    }
                    if let Some((axis, limit)) = clip {
                        if w * face[0][axis] + u * face[1][axis] + v * face[2][axis] > limit {
                            continue;
                        }
                    }
                    let z = p[2] + u * a[2] + v * b[2];
                    let idx = y * n + x;
                    if z >= depth[idx] {
                        continue;
                    }
                    depth[idx] = z;
                    let g = if c.wire && u.min(v).min(w) > 0.095 {
                        shade * 0.28
                    } else {
                        shade
                    };
                    out[4 * idx..4 * idx + 4].copy_from_slice(&[
                        (g * 247.) as u8,
                        (g * 229.) as u8,
                        (g * 200.) as u8,
                        (c.opacity.clamp(0.05, 1.) * 255.) as u8,
                    ]);
                }
            }
        }
        Ok(out)
    }
}
