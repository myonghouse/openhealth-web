use super::*;

impl Imaging {
    pub(super) fn store_segment(&mut self, index: usize, bytes: &[u8]) -> Result<(), String> {
        // Each derived volume uses float storage for the existing surface renderer.
        // Share the original 64 Mi voxel budget across series, excluding the slot being replaced.
        let retained: usize = self
            .derived
            .iter()
            .filter(|(id, _)| **id != index)
            .map(|(_, mask)| mask.dims.iter().product::<usize>())
            .sum();
        if bytes.len() > (64 << 20) - retained {
            return Err("mask_limit".into());
        }
        let mask = self.series.get(index).ok_or("series")?.mask_from(bytes)?;
        self.mesh = None;
        self.derived.insert(index, mask);
        Ok(())
    }
}

impl Series {
    pub(super) fn mask_from(&self, bytes: &[u8]) -> Result<Self, String> {
        let [w, h, d] = self.dims;
        if !self.stack
            || bytes.len() != w * h * d
            || bytes.len() > 64 << 20
            || bytes.iter().any(|&n| n > 1)
        {
            return Err("mask".into());
        }
        Ok(Self {
            key: String::new(),
            study: self.study.clone(),
            kind: "SEG".into(),
            label: "Local mask".into(),
            tags: BTreeMap::new(),
            dims: self.dims,
            spacing: self.spacing,
            axes: self.axes,
            calibrated: true,
            stack: true,
            window: [1., 2.],
            inverse: false,
            multi: false,
            slices: bytes
                .chunks(w * h)
                .zip(&self.slices)
                .map(|(frame, source)| Slice {
                    padding: None,
                    instance: source.instance,
                    sop: source.sop.clone(),
                    origin: source.origin,
                    rgb: None,
                    pixels: frame.iter().map(|&x| x as f32).collect(),
                })
                .collect(),
        })
    }
    pub(super) fn overlay(
        &self,
        mask: &Self,
        cmd: &Command,
        end: usize,
    ) -> Result<Vec<u8>, String> {
        let [u, _, _] = self.plane(&cmd.plane)?;
        let mut pixels = self.render(cmd, end)?;
        for (i, p) in pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let (x, y) = (i % self.dims[u], i / self.dims[u]);
            let z = if cmd.plane == "axial" {
                cmd.index
            } else {
                self.dims[2] - 1 - y
            };
            if (cmd.start..=end).contains(&z) && mask.slice_value(&cmd.plane, cmd.index, x, y) > 0.
            {
                p[0] = p[0] / 2 + 122;
                p[1] = p[1] / 2 + 54;
                p[2] = p[2] / 2 + 12;
            }
        }
        Ok(pixels)
    }
}
