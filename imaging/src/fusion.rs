// Patient-space sampling of co-referenced images. No registration is inferred.
use super::*;

pub(super) struct Fusion<'a> {
    target: &'a Series,
    offset: V3,
    basis: [V3; 3],
}

impl Series {
    pub(super) fn compatible(&self, other: &Series) -> bool {
        self.stack
            && other.stack
            && self.study.subject.is_some()
            && self.study.subject == other.study.subject
            && self.study.space.is_some()
            && self.study.space == other.study.space
            && matches!(
                (self.kind.as_str(), other.kind.as_str()),
                ("CT", "PT") | ("MR", "MR")
            )
            && (self.kind != "MR"
                || self.tags.get("ComplexImageComponent")
                    == other.tags.get("ComplexImageComponent"))
            && !std::ptr::eq(self, other)
    }

    pub(super) fn transform<'a>(&self, target: &'a Series) -> Result<Fusion<'a>, &'static str> {
        if !self.compatible(target) {
            return Err("registration");
        }
        let from = self.slices[0].origin.ok_or("geometry")?;
        let to = target.slices[0].origin.ok_or("geometry")?;
        let project = |v| std::array::from_fn(|k| dot(v, target.axes[k]) / target.spacing[k]);
        let offset = project(std::array::from_fn(|k| from[k] - to[k]));
        let basis: [V3; 3] =
            std::array::from_fn(|i| project(self.axes[i].map(|v| v * self.spacing[i])));
        // Exclude stacks entirely outside any target axis.
        for k in 0..3 {
            let mut lo = offset[k];
            let mut hi = lo;
            for (axis, n) in basis.iter().zip(self.dims) {
                let delta = axis[k] * (n - 1) as f32;
                lo += delta.min(0.);
                hi += delta.max(0.);
            }
            if hi < -0.001 || lo > (target.dims[k] - 1) as f32 + 0.001 {
                return Err("registration");
            }
        }
        Ok(Fusion {
            target,
            offset,
            basis,
        })
    }
}

impl Fusion<'_> {
    pub(super) fn sample(&self, p: [usize; 3]) -> Option<f32> {
        let s = self.target;
        let mut a = [0; 3];
        let mut b = [0; 3];
        let mut t = [0.; 3];
        for i in 0..3 {
            let v = self.offset[i]
                + self.basis[0][i] * p[0] as f32
                + self.basis[1][i] * p[1] as f32
                + self.basis[2][i] * p[2] as f32;
            let max = s.dims[i] - 1;
            if !(-0.001..=max as f32 + 0.001).contains(&v) {
                return None;
            }
            let v = v.clamp(0., max as f32);
            a[i] = v as usize;
            b[i] = (a[i] + 1).min(max);
            t[i] = v - a[i] as f32;
        }
        let lerp = |x: f32, y: f32, u: f32| x + (y - x) * u;
        let row = |y, z| lerp(s.at(a[0], y, z), s.at(b[0], y, z), t[0]);
        let plane = |z| lerp(row(a[1], z), row(b[1], z), t[1]);
        Some(lerp(plane(a[2]), plane(b[2]), t[2]))
    }
    pub(super) fn pixel(&self, p: [usize; 3], value: f32, c: &Command, base: u8) -> [u8; 4] {
        let Some(v) = self.sample(p) else {
            return if self.target.kind == "MR" {
                [0, 0, 0, 255]
            } else {
                [base, base, base, 255]
            };
        };
        if self.target.kind == "MR" {
            let g = render::gray((value - v).max(0.), c, false);
            return [g, g, g, 255];
        }
        let level = ((v - c.floor) / (c.ceiling - c.floor)).clamp(0., 1.);
        let alpha = c.blend.clamp(0., 1.) * level.sqrt();
        let [r, g, b] =
            hot(level).map(|x| ((1. - alpha) * base as f32 + alpha * x as f32).round() as u8);
        [r, g, b, 255]
    }
}
pub(super) fn hot(f: f32) -> [u8; 3] {
    std::array::from_fn(|i| ((3. * f - i as f32) * 255.).round() as u8)
}
