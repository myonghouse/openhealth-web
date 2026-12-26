use super::*;
use dicom_object::InMemDicomObject;

// PS3.3 C.11. The descriptor's first and last words are unsigned even for SS.
#[derive(Clone, PartialEq)]
pub(super) struct Lut {
    first: i32,
    maximum: u16,
    entries: Vec<u16>,
}
impl Lut {
    pub(super) fn read(obj: &InMemDicomObject, name: &str) -> Result<Option<Self>, &'static str> {
        let Ok(seq) = obj.element_by_name(name) else {
            return Ok(None);
        };
        let items = seq.value().items().ok_or("lut")?;
        if name == "ModalityLUTSequence" && items.len() != 1 {
            return Err("lut");
        }
        let item = items.first().ok_or("lut")?;
        let desc = item
            .element_by_name("LUTDescriptor")
            .map_err(|_| "lut")?
            .to_multi_int::<i32>()
            .map_err(|_| "lut")?;
        let [count, first, bits] = desc.as_slice() else {
            return Err("lut");
        };
        if !(8..=16).contains(bits) || (name == "ModalityLUTSequence" && !matches!(*bits, 8 | 16)) {
            return Err("lut");
        }
        let count = match *count as u16 {
            0 => 65536,
            n => n as usize,
        };
        let maximum = ((1u32 << bits) - 1) as u16;
        let bytes = item
            .element_by_name("LUTData")
            .map_err(|_| "lut")?
            .to_bytes()
            .map_err(|_| "lut")?;
        let entries: Vec<_> = if bytes.len() == count * 2 {
            bytes
                .as_chunks::<2>()
                .0
                .iter()
                .map(|p| u16::from_ne_bytes([p[0], p[1]]))
                .collect()
        } else if *bits == 8 && bytes.len() == count.next_multiple_of(2) {
            bytes[..count].iter().map(|v| *v as u16).collect()
        } else {
            return Err("lut");
        };
        if entries.iter().any(|v| *v > maximum) {
            return Err("lut");
        }
        Ok(Some(Self {
            first: *first,
            maximum,
            entries,
        }))
    }
    pub(super) fn map(&self, v: f32) -> f32 {
        let i = ((v.round() - self.first as f32) as usize).min(self.entries.len() - 1);
        self.entries[i] as f32
    }
}
impl Series {
    #[inline]
    pub(super) fn shade(&self, value: f32, c: &Command) -> u8 {
        if c.voi == Some(modality::Voi::Table) {
            if let Some(lut) = &self.study.voi_lut {
                let gray = (lut.map(value) * 255. / lut.maximum as f32).round() as u8;
                return if self.inverse ^ c.invert {
                    255 - gray
                } else {
                    gray
                };
            }
        }
        render::gray(value, c, self.inverse)
    }
}
