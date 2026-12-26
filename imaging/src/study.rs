use super::*;
use dicom_object::InMemDicomObject as Object;
use sha2::{Digest, Sha256};

#[derive(Default, Clone)]
pub(super) struct Study {
    pub subject: Option<(String, String)>,
    pub voi_lut: Option<lut::Lut>,
    pub space: Option<(String, String)>,
    pub windows: Vec<[f32; 2]>,
    pub date: String,
    pub video: Option<Vec<u8>>,
    pub times: Vec<f32>,
    pub trim: Option<[usize; 2]>,
    pub scout: bool,
    pub fps: Option<f32>,
    pub spatial_frames: bool,
}

impl Series {
    pub(super) fn fingerprint(&self) -> String {
        // Bind saved coordinates to the ordered instances, not to a mutable catalog index.
        let mut hash = Sha256::new();
        hash.update(self.key.as_bytes());
        hash.update(serde_json::to_vec(&(self.dims, self.spacing, self.axes)).unwrap_or_default());
        for slice in &self.slices {
            hash.update(slice.instance.to_le_bytes());
            hash.update([0]);
            hash.update(slice.sop.as_bytes());
            for x in slice.origin.unwrap_or_default() {
                hash.update(x.to_le_bytes())
            }
        }
        format!("{:x}", hash.finalize())
    }
}
impl Imaging {
    pub(super) fn commit_history(&mut self) -> Result<Value, String> {
        let mut incoming = self.pending.take().ok_or("empty")?;
        if incoming.series.is_empty() {
            return Err("unsupported".into());
        }
        if incoming.skipped > 0 {
            return Err("incomplete".into());
        }
        if self.series.len() + incoming.series.len() > 256
            || self
                .series
                .iter()
                .chain(&incoming.series)
                .map(|s| s.slices.len())
                .sum::<usize>()
                > 4096
        {
            return Err("limit".into());
        }
        for s in &mut incoming.series {
            s.finalize();
            if self
                .series
                .iter()
                .any(|old| old.fingerprint() == s.fingerprint())
            {
                return Err("duplicate".into());
            }
        }
        self.voxels = incoming.voxels;
        self.series.append(&mut incoming.series);
        Ok(self.describe())
    }
    pub(super) fn describe(&self) -> Value {
        let rows = self
            .series
            .iter()
            .enumerate()
            .map(|(index, s)| {
                let mut row = s.meta();
                // A session-local group number is enough for the UI. No patient ID crosses the bridge.
                let subject = s.study.subject.as_ref().and_then(|key| {
                    self.series
                        .iter()
                        .position(|other| other.study.subject.as_ref() == Some(key))
                });
                row["hasLut"] = json!(s.study.voi_lut.is_some());
                row["peers"] = json!(self
                    .series
                    .iter()
                    .enumerate()
                    .filter_map(|(i, o)| s.transform(o).ok().map(|_| i))
                    .collect::<Vec<_>>());
                row["unit"] = json!(s.unit());
                row["windows"] = json!(s.study.windows);
                row["radiograph"] = json!(s.projection());
                row["subject"] = json!(subject);
                row["date"] = json!(s.study.date);
                row["video"] = json!(s.study.video.is_some());
                row["times"] = json!(s.study.times);
                row["trim"] = json!(s.study.trim);
                row["scout"] = json!(s.study.scout);
                row["cine"] = json!(s.multi && !s.stack);
                row["fps"] = json!(s.study.fps);
                row["reference"] = json!(s.fingerprint());
                row["portable"] = json!(
                    s.key.starts_with("phantom")
                        || (!s.key.is_empty() && s.slices.iter().all(|sl| !sl.sop.is_empty()))
                );
                if row["portable"] == false {
                    row["reference"] = json!(format!("session-{index}"))
                }
                row
            })
            .collect::<Vec<_>>();
        json!({"series":rows,"skipped":self.skipped})
    }
}
fn items<'a>(obj: &'a Object, key: &str) -> Option<&'a [Object]> {
    obj.element_by_name(key).ok()?.value().items()
}
fn vector(obj: &Object, key: &str) -> Option<Vec<f32>> {
    obj.element_by_name(key)
        .ok()?
        .to_multi_float32()
        .ok()
        .filter(|v| v.iter().all(|x| x.is_finite()))
}
fn group(frame: &Object, seq: &str, tag: &str) -> Option<Vec<f32>> {
    vector(items(frame, seq)?.first()?, tag)
}

// Enhanced CT/MR. Keep temporal, mixed orientation or incomplete acquisitions in source order.
pub(super) struct SpatialFrames {
    pub spacing: Vec<f32>,
    pub orientation: Vec<f32>,
    pub origins: Vec<V3>,
}
pub(super) fn enhanced(obj: &Object, d: usize) -> Option<SpatialFrames> {
    let frames = items(obj, "PerFrameFunctionalGroupsSequence")?;
    if frames.len() != d || d < 2 {
        return None;
    }
    let shared = items(obj, "SharedFunctionalGroupsSequence").and_then(|a| a.first());
    let value = |f: &Object, seq: &str, k: &str| {
        group(f, seq, k).or_else(|| shared.and_then(|g| group(g, seq, k)))
    };
    let spacing = value(&frames[0], "PixelMeasuresSequence", "PixelSpacing")?;
    let orientation = value(
        &frames[0],
        "PlaneOrientationSequence",
        "ImageOrientationPatient",
    )?;
    let mut origins = Vec::with_capacity(d);
    for f in frames {
        if value(f, "PixelMeasuresSequence", "PixelSpacing")? != spacing
            || value(f, "PlaneOrientationSequence", "ImageOrientationPatient")? != orientation
        {
            return None;
        }
        let p = group(f, "PlanePositionSequence", "ImagePositionPatient")?;
        origins.push(p.try_into().ok()?);
    }
    Some(SpatialFrames {
        spacing,
        orientation,
        origins,
    })
}
// Only apply a single full-frame 2D region calibrated in centimetres on both axes.
pub(super) fn ultrasound_spacing(obj: &Object, w: usize, h: usize) -> Option<Vec<f32>> {
    let [region] = items(obj, "SequenceOfUltrasoundRegions")? else {
        return None;
    };
    let get = |k: &str| region.element_by_name(k).ok()?.to_int::<usize>().ok();
    if get("RegionSpatialFormat")? != 1
        || get("PhysicalUnitsXDirection")? != 3
        || get("PhysicalUnitsYDirection")? != 3
        || get("RegionLocationMinX0")? != 0
        || get("RegionLocationMinY0")? != 0
        || get("RegionLocationMaxX1")? != w - 1
        || get("RegionLocationMaxY1")? != h - 1
    {
        return None;
    }
    Some(vec![
        vector(region, "PhysicalDeltaY")?.first()?.abs() * 10.,
        vector(region, "PhysicalDeltaX")?.first()?.abs() * 10.,
    ])
}

pub(super) fn date(da: &str) -> String {
    if da.len() == 8 && da.bytes().all(|b| b.is_ascii_digit()) {
        format!("{}-{}-{}", &da[..4], &da[4..6], &da[6..])
    } else {
        String::new()
    }
}
