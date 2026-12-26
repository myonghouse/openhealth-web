use super::*;

#[derive(Clone, Copy, Deserialize, Default, PartialEq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub(super) enum Voi {
    #[default]
    Linear,
    LinearExact,
    Sigmoid,
    Table,
}

impl Series {
    pub(super) fn voi(&self) -> Voi {
        if self.study.voi_lut.is_some() && self.study.windows.is_empty() {
            return Voi::Table;
        }
        match self.tags.get("VOILUTFunction").map(String::as_str) {
            Some("SIGMOID") => Voi::Sigmoid,
            Some("LINEAR_EXACT") => Voi::LinearExact,
            None if self.kind == "PT" => Voi::LinearExact,
            _ => Voi::Linear,
        }
    }
    pub(super) fn unit(&self) -> String {
        let field = |name: &str| self.tags.get(name).map(String::as_str).unwrap_or("");
        match self.kind.as_str() {
            "CT" if !self.study.scout && matches!(field("RescaleType"), "HU" | "") => "HU".into(),
            "PT" => match field("Units") {
                "GML" => format!(
                    "SUV {}",
                    match field("SUVType") {
                        "" => "BW",
                        x => x,
                    }
                ),
                "BQML" => "Bq/mL".into(),
                "" => "signal".into(),
                v => v.to_owned(),
            },
            _ => "signal".into(),
        }
    }
    pub(super) fn projection(&self) -> bool {
        matches!(self.kind.as_str(), "DX" | "CR" | "MG" | "RF" | "XA" | "IO")
    }
    pub(super) fn coordinate(&self, plane: &str, index: usize, x: usize, y: usize) -> [usize; 3] {
        match plane {
            "coronal" => [x, index, self.dims[2] - 1 - y],
            "sagittal" => [index, x, self.dims[2] - 1 - y],
            _ => [x, y, index],
        }
    }
    pub(super) fn display(&self, c: &Command, other: Option<&Series>) -> Result<Vec<u8>, String> {
        let [u, v, a] = self.plane(&c.plane)?;
        if c.index >= self.dims[a] || !c.valid_window() || self.slices[0].rgb.is_some() {
            return Err("window".into());
        }
        let transform = other.map(|s| self.transform(s)).transpose()?;
        if let Some(o) = other {
            if c.radius > 0 || (o.kind == "PT" && c.ceiling <= c.floor) {
                return Err("range".into());
            }
        }
        if c.radius > 0
            && (!self.stack
                || c.radius > 128
                || !matches!(c.projection.as_str(), "max" | "min" | "mean"))
        {
            return Err("geometry".into());
        }
        let start = c.index.saturating_sub(c.radius);
        let end = (c.index + c.radius).min(self.dims[a] - 1);
        let mut bytes = Vec::with_capacity(self.dims[u] * self.dims[v] * 4);
        // Reduce complete rows to keep the hot loop contiguous and use only a
        // scanline of scratch space, including sagittal and coronal slabs.
        let mut row = vec![0.; self.dims[u]];
        for y in 0..self.dims[v] {
            if c.radius > 0 {
                row.fill(match c.projection.as_str() {
                    "max" => f32::NEG_INFINITY,
                    "min" => f32::INFINITY,
                    _ => 0.,
                });
                let reduce = |row: &mut [f32], values: &[f32]| match c.projection.as_str() {
                    "max" => row.iter_mut().zip(values).for_each(|(d, s)| *d = d.max(*s)),
                    "min" => row.iter_mut().zip(values).for_each(|(d, s)| *d = d.min(*s)),
                    _ => row.iter_mut().zip(values).for_each(|(d, s)| *d += s),
                };
                let w = self.dims[0];
                if a == 0 {
                    let slice = &self.slices[self.dims[2] - 1 - y].pixels;
                    for (dest, source) in row.iter_mut().zip(slice.chunks_exact(w)) {
                        let range = &source[start..=end];
                        *dest = match c.projection.as_str() {
                            "max" => range.iter().copied().fold(f32::NEG_INFINITY, f32::max),
                            "min" => range.iter().copied().fold(f32::INFINITY, f32::min),
                            _ => range.iter().sum(),
                        };
                    }
                } else {
                    for i in start..=end {
                        let (slice, offset) = if a == 2 {
                            (i, y * w)
                        } else {
                            (self.dims[2] - 1 - y, i * w)
                        };
                        reduce(&mut row, &self.slices[slice].pixels[offset..offset + w]);
                    }
                }
                if c.projection == "mean" {
                    for v in &mut row {
                        *v /= (end - start + 1) as f32;
                    }
                }
            }
            for (x, &projected) in row.iter().enumerate() {
                let mut value = if c.radius > 0 {
                    projected
                } else {
                    self.slice_value(&c.plane, start, x, y)
                };
                if c.sharpen > 0. && self.projection() {
                    let at = |i, j| self.at(i, j, c.index);
                    let blur = (at(x.saturating_sub(1), y)
                        + at((x + 1).min(self.dims[0] - 1), y)
                        + at(x, y.saturating_sub(1))
                        + at(x, (y + 1).min(self.dims[1] - 1)))
                        * 0.25;
                    value += (value - blur) * c.sharpen.min(2.);
                }
                let g = self.shade(value, c);
                let rgba = if let Some(t) = &transform {
                    t.pixel(self.coordinate(&c.plane, c.index, x, y), value, c, g)
                } else if c.hot {
                    let [r, g, b] = fusion::hot(g as f32 / 255.);
                    [r, g, b, 255]
                } else {
                    [g, g, g, 255]
                };
                bytes.extend(rgba);
            }
        }
        Ok(bytes)
    }

    // Use a bounded deterministic sample to avoid sorting a full radiograph.
    pub(super) fn auto_window(&self, index: usize) -> Result<Value, String> {
        let slice = self.slices.get(index).ok_or("slice")?;
        let data = &slice.pixels;
        let step = data.len().div_ceil(65536);
        let mut values: Vec<f32> = data
            .chunks(step)
            .enumerate()
            .filter_map(|(i, chunk)| {
                let mid = chunk.len() / 2;
                (!slice.padded(i * step + mid)).then_some(chunk[mid])
            })
            .collect();
        if values.is_empty() {
            return Err("window".into());
        }
        values.sort_unstable_by(f32::total_cmp);
        let trim = values.len() / 100;
        let low = values[trim];
        let high = values[values.len() - 1 - trim];
        let min = if self.voi() == Voi::Linear { 1. } else { 0.001 };
        Ok(json!({"center":low*0.5+high*0.5,"width":(high-low).max(min)}))
    }
}
impl Command {
    pub(super) fn valid_window(&self) -> bool {
        self.width > 0. && (self.width >= 1. || self.voi != Some(Voi::Linear))
    }
}
