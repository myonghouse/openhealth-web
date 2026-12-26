// User-defined ROIs use continuous image coordinates. A pixel belongs to the
// region when its center falls inside the outline. Profiles never infer a diagnosis.
use super::*;

#[derive(Deserialize)]
pub(super) struct Region {
    shape: String,
    points: Vec<[f32; 2]>,
    first: usize,
    last: usize,
}
struct Raster {
    x0: usize,
    y0: usize,
    w: usize,
    h: usize,
    mask: Vec<bool>,
    count: usize,
}
impl Region {
    fn raster(&self, [w, h, d]: [usize; 3]) -> Result<Raster, String> {
        if self.first > self.last
            || self.last >= d
            || self.points.len() < 2
            || self.points.len() > 256
            || self
                .points
                .iter()
                .any(|[x, y]| *x < 0. || *y < 0. || *x > w as f32 || *y > h as f32)
        {
            return Err("region".into());
        }
        let bounds = |a: usize| {
            self.points
                .iter()
                .map(|p| p[a])
                .fold((f32::MAX, 0f32), |(l, r), x| (l.min(x), r.max(x)))
        };
        let ((l, r), (t, b)) = (bounds(0), bounds(1));
        let (x0, y0) = (l.floor() as usize, t.floor() as usize);
        let (rw, rh) = (r.ceil() as usize - x0, b.ceil() as usize - y0);
        if l >= r || t >= b || rw * rh > 16 << 20 {
            return Err("region".into());
        }
        let mut mask = vec![false; rw * rh];
        let mut count = 0;
        for j in 0..rh {
            let y = (j + y0) as f32 + 0.5;
            let mut edges = Vec::new();
            if self.shape == "polygon" {
                let mut prev = *self.points.last().unwrap();
                for &[x1, y1] in &self.points {
                    let [x2, y2] = prev;
                    if (y1 > y) != (y2 > y) {
                        edges.push(x1 + (x2 - x1) * (y - y1) / (y2 - y1))
                    }
                    prev = [x1, y1]
                }
                edges.sort_by(f32::total_cmp);
            }
            for i in 0..rw {
                let x = (i + x0) as f32 + 0.5;
                let inside = match self.shape.as_str() {
                    "ellipse" => {
                        ((2. * x - r - l) / (r - l)).powi(2) + ((2. * y - b - t) / (b - t)).powi(2)
                            <= 1.
                    }
                    "rect" => x >= l && x < r && y >= t && y < b,
                    "polygon" => edges.partition_point(|e| *e <= x) % 2 == 1,
                    _ => return Err("region".into()),
                };
                mask[j * rw + i] = inside;
                count += usize::from(inside);
            }
        }
        if count == 0 {
            return Err("region".into());
        }
        Ok(Raster {
            x0,
            y0,
            w: rw,
            h: rh,
            mask,
            count,
        })
    }
}
impl Raster {
    fn contains(&self, x: usize, y: usize) -> bool {
        (self.x0..self.x0 + self.w).contains(&x)
            && (self.y0..self.y0 + self.h).contains(&y)
            && self.mask[(y - self.y0) * self.w + x - self.x0]
    }
    fn stats(&self, s: &Series, z: usize, cmd: &Command) -> (Stats, usize) {
        let mut all = Stats::default();
        let mut hits = 0;
        for (i, included) in self.mask.iter().enumerate() {
            if *included {
                let v = s.at(self.x0 + i % self.w, self.y0 + i / self.w, z);
                all.add(v);
                hits += usize::from((cmd.threshold..=cmd.upper).contains(&v));
            }
        }
        (all, hits)
    }
}
fn tint(f: f32) -> [u8; 3] {
    let palette = [
        [24., 43., 114.],
        [25., 167., 207.],
        [63., 226., 177.],
        [255., 208., 70.],
        [251., 65., 66.],
    ];
    let level = f.clamp(0., 1.) * 4.;
    let i = (level as usize).min(3);
    std::array::from_fn(|k| {
        (palette[i][k] + (palette[i + 1][k] - palette[i][k]) * (level - i as f32)) as u8
    })
}
impl Series {
    pub(super) fn profile(&self, c: &Command) -> Result<Value, String> {
        let region = c.region.as_ref().ok_or("region")?;
        let mask = region.raster(self.dims)?;
        let mut selected = 0usize;
        let mut frames = Vec::new();
        for z in region.first..=region.last {
            let (stats, hits) = mask.stats(self, z, c);
            let mut item = stats.result();
            item["index"] = json!(z);
            item["hits"] = json!(hits);
            selected += hits;
            frames.push(item);
        }
        let area = self.spacing[0] * self.spacing[1];
        Ok(
            json!({"frames":frames,"count":mask.count,"area":self.calibrated.then_some(area*mask.count as f32),
      "selected":selected,"ml":self.stack.then_some(selected as f32*area*self.spacing[2]/1000.)}),
        )
    }
    pub(super) fn review(&self, c: &Command) -> Result<Vec<u8>, String> {
        let [w, h, _] = self.dims;
        let slice = self.slices.get(c.index).ok_or("slice")?;
        if !c.valid_window() || c.size > 8192 {
            return Err("window".into());
        }
        let tw = if c.size == 0 { w } else { c.size.min(w) };
        let th = (h * tw / w).max(1);
        if c.mode == "off" && tw == w {
            let mut bytes = vec![255; w * h * 4];
            for (i, rgba) in bytes.as_chunks_mut::<4>().0.iter_mut().enumerate() {
                if let Some(rgb) = &slice.rgb {
                    rgba[..3].copy_from_slice(&rgb[i * 3..i * 3 + 3]);
                } else {
                    let g = self.shade(slice.pixels[i], c);
                    *rgba = [g, g, g, 255];
                }
            }
            return Ok(bytes);
        }
        let region = c
            .region
            .as_ref()
            .filter(|r| c.mode != "off" && (r.first..=r.last).contains(&c.index));
        let mask = region.map(|r| r.raster(self.dims)).transpose()?;
        let (mean, sd) = if let Some(m) = mask.as_ref().filter(|_| c.mode == "deviation") {
            let (stats, _) = m.stats(self, c.index, c);
            let mean = stats.sum / stats.n as f64;
            (
                mean as f32,
                (stats.squares / stats.n as f64 - mean * mean)
                    .max(0.)
                    .sqrt() as f32,
            )
        } else {
            (0., 0.)
        };
        let alpha = c.opacity.clamp(0., 1.);
        let mut out = Vec::with_capacity(tw * th * 4);
        for j in 0..th {
            let y = (2 * j + 1) * h / (2 * th);
            for i in 0..tw {
                let x = (2 * i + 1) * w / (2 * tw);
                let k = y * w + x;
                let v = slice.pixels[k];
                let mut px = if let Some(color) = &slice.rgb {
                    std::array::from_fn(|i| color[3 * k + i])
                } else {
                    [self.shade(v, c); 3]
                };
                let active = mask.as_ref().is_some_and(|m| m.contains(x, y));
                let level = match c.mode.as_str() {
                    "signal" if c.region.is_none() || active => {
                        Some((v - c.center) / c.width + 0.5)
                    }
                    "deviation" if active => Some((v - mean).abs() / (3. * sd).max(0.00001)),
                    "band" if active && (c.threshold..=c.upper).contains(&v) => Some(1.),
                    _ => None,
                };
                if let Some(value) = level {
                    let color = tint(value);
                    for a in 0..3 {
                        px[a] =
                            ((1. - alpha) * px[a] as f32 + alpha * color[a] as f32).round() as u8
                    }
                }
                out.extend(px);
                out.push(255);
            }
        }
        Ok(out)
    }
    pub(super) fn focus(&self, c: &Command) -> Result<Vec<u8>, String> {
        let region = c.region.as_ref().ok_or("region")?;
        if !self.stack || region.first >= region.last {
            return Err("geometry".into());
        }
        let mask = region.raster(self.dims)?;
        let dims = [mask.w + 2, mask.h + 2, region.last - region.first + 3];
        if dims[0] * dims[1] > (16 << 20) / dims[2] {
            return Err("limit".into());
        }
        let mut slices = Vec::new();
        let mut found = false;
        for k in 0..dims[2] {
            let mut pixels = vec![0.; dims[0] * dims[1]];
            if k > 0 && k + 1 < dims[2] {
                for (i, &keep) in mask.mask.iter().enumerate() {
                    let (x, y) = (i % mask.w, i / mask.w);
                    if keep
                        && (c.threshold..=c.upper).contains(&self.at(
                            mask.x0 + x,
                            mask.y0 + y,
                            region.first + k - 1,
                        ))
                    {
                        pixels[(y + 1) * dims[0] + x + 1] = 1.;
                        found = true;
                    }
                }
            }
            slices.push(Slice {
                padding: None,
                pixels,
                rgb: None,
                instance: k as i32,
                sop: String::new(),
                origin: None,
            });
        }
        if !found {
            return Err("no_surface".into());
        }
        let local = Series {
            dims,
            spacing: self.spacing,
            slices,
            kind: "SEG".into(),
            key: String::new(),
            label: String::new(),
            tags: BTreeMap::new(),
            study: Default::default(),
            calibrated: true,
            axes: self.axes,
            window: [1., 2.],
            inverse: false,
            multi: false,
            stack: true,
        };
        let render = Command {
            threshold: 0.5,
            upper: 1.5,
            width: 2.,
            center: 1.,
            yaw: c.yaw,
            pitch: c.pitch,
            opacity: 1.,
            plane: "volume".into(),
            size: c.size,
            ..Default::default()
        };
        if c.op == "roi_stl" {
            return Ok(local
                .surface(mesh::Key::from_command(&render, dims[2] - 1)?)?
                .stl());
        }
        local.render(&render, dims[2] - 1)
    }
}
