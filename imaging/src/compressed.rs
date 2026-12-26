// Normalize encapsulated JPEG-LS and JPEG 2000 before the shared modality pipeline.
use dicom_core::{DataElement, PrimitiveValue, Tag, VR};
use dicom_object::DefaultDicomObject;
const BAD: &str = "codec";
pub(super) fn normalize(obj: &mut DefaultDicomObject, budget: usize) -> Result<(), &'static str> {
    let ls = match obj.meta().transfer_syntax() {
        "1.2.840.10008.1.2.4.80" | "1.2.840.10008.1.2.4.81" => true,
        "1.2.840.10008.1.2.4.90" | "1.2.840.10008.1.2.4.91" => false,
        _ => return Ok(()),
    };
    let num = |name: &str| {
        obj.element_by_name(name)
            .ok()
            .and_then(|x| x.to_int::<usize>().ok())
    };
    let (w, h, d, n, bits) = (
        num("Columns").ok_or(BAD)?,
        num("Rows").ok_or(BAD)?,
        num("NumberOfFrames").unwrap_or(1),
        num("SamplesPerPixel").ok_or(BAD)?,
        num("BitsAllocated").ok_or(BAD)?,
    );
    if !(1..=8192).contains(&w)
        || !(1..=8192).contains(&h)
        || !(1..=4096).contains(&d)
        || w * h > budget.min(32 << 20) / d
    {
        return Err("limit");
    }
    if !matches!((n, bits), (1, 8 | 16) | (3, 8)) {
        return Err(BAD);
    }
    let data = obj.element_by_name("PixelData").map_err(|_| BAD)?.value();
    let fragments = data.fragments().ok_or(BAD)?;
    let offsets = data.offset_table().unwrap_or_default();
    let mut frames = Vec::new();
    if offsets.is_empty() {
        if d == 1 {
            frames.push(fragments)
        } else if fragments.len() == d {
            frames.extend(fragments.chunks(1))
        } else {
            return Err(BAD);
        }
    } else {
        if offsets.len() != d || offsets[0] != 0 {
            return Err(BAD);
        }
        let (mut start, mut offset) = (0, 0);
        for (i, f) in fragments.iter().enumerate() {
            if offsets.get(frames.len() + 1) == Some(&offset) {
                frames.push(&fragments[start..i]);
                start = i
            }
            offset += 8 + f.len() as u32;
        }
        frames.push(&fragments[start..]);
        if frames.len() != d {
            return Err(BAD);
        }
    }
    let mut raw = Vec::with_capacity(w * h * d * n * (bits / 8));
    let valid = |x: u32, y: u32, k: usize| x as usize == w && y as usize == h && k == n;
    for parts in frames {
        let encoded = parts.concat();
        let planes: Vec<Vec<u16>> = if ls {
            let header = jpegls::read_header(&encoded).map_err(|_| BAD)?;
            if !valid(header.width, header.height, header.component_ids.len())
                || header.bits_per_sample as usize > bits
            {
                return Err(BAD);
            }
            let image = jpegls::decode_image(&encoded).map_err(|_| BAD)?;
            image.samples.chunks(w * h).map(|p| p.to_vec()).collect()
        } else {
            let header = rust_j2k::read_header(&encoded).map_err(|_| BAD)?;
            if !valid(header.width, header.height, header.components.len()) {
                return Err(BAD);
            }
            let image = rust_j2k::decode(&encoded).map_err(|_| BAD)?;
            let mut result = Vec::new();
            for i in 0..n {
                let p = image.component(i).ok_or(BAD)?;
                if p.width as usize != w || p.height as usize != h || p.bit_depth as usize > bits {
                    return Err(BAD);
                }
                result.push(p.samples.iter().map(|v| *v as u16).collect());
            }
            result
        };
        if planes.len() != n || planes.iter().any(|p| p.len() != w * h) {
            return Err(BAD);
        }
        for i in 0..w * h {
            for plane in &planes {
                if bits == 16 {
                    raw.extend(plane[i].to_le_bytes())
                } else {
                    raw.push(plane[i] as u8)
                }
            }
        }
    }
    if n == 3 {
        obj.put(DataElement::new(
            Tag(0x28, 6),
            VR::US,
            PrimitiveValue::from(0_u16),
        ));
        if !ls {
            obj.put(DataElement::new(Tag(0x28, 4), VR::CS, "RGB"));
        }
    }
    obj.put(DataElement::new(
        Tag(0x7fe0, 0x10),
        VR::OB,
        PrimitiveValue::from(raw),
    ));
    obj.update_meta(|m| m.transfer_syntax = "1.2.840.10008.1.2.1".into());
    Ok(())
}

// A native YBR_FULL_422 pair stores Y1,Y2,Cb,Cr. Expand before dicom-rs
// computes uncompressed per-frame offsets. Encapsulated codecs own their color conversion.
pub(super) fn expand_422(obj: &mut DefaultDicomObject, budget: usize) -> Result<(), &'static str> {
    if !matches!(
        obj.meta().transfer_syntax(),
        "1.2.840.10008.1.2"
            | "1.2.840.10008.1.2.1"
            | "1.2.840.10008.1.2.1.99"
            | "1.2.840.10008.1.2.2"
    ) || obj
        .element_by_name("PhotometricInterpretation")
        .ok()
        .and_then(|v| v.to_str().ok())
        .as_deref()
        != Some("YBR_FULL_422")
    {
        return Ok(());
    }
    let num = |n: &str| obj.element_by_name(n).ok()?.to_int::<usize>().ok();
    let w = num("Columns").ok_or(BAD)?;
    let h = num("Rows").ok_or(BAD)?;
    let d = num("NumberOfFrames").unwrap_or(1);
    if w == 0
        || !w.is_multiple_of(2)
        || w > 8192
        || h == 0
        || h > 8192
        || d == 0
        || d > 4096
        || w * h > budget.min(32 << 20) / d
        || num("BitsAllocated") != Some(8)
        || num("SamplesPerPixel") != Some(3)
        || num("PlanarConfiguration") != Some(0)
    {
        return Err(BAD);
    }
    let raw = obj
        .element_by_name("PixelData")
        .map_err(|_| BAD)?
        .to_bytes()
        .map_err(|_| BAD)?;
    if raw.len() != w * h * d * 2 {
        return Err(BAD);
    }
    let mut pixels = Vec::with_capacity(w * h * d * 3);
    for &[a, b, u, v] in raw.as_chunks::<4>().0 {
        pixels.extend([a, u, v, b, u, v])
    }
    obj.put(DataElement::new(Tag(0x28, 4), VR::CS, "YBR_FULL"));
    obj.put(DataElement::new(
        Tag(0x7fe0, 0x10),
        VR::OB,
        PrimitiveValue::from(pixels),
    ));
    Ok(())
}
