// Container extraction only. The browser/AVFoundation owns video decoding and timing.
use super::*;
use dicom_object::DefaultDicomObject;

pub(super) fn mp4(obj: &DefaultDicomObject, budget: usize) -> Result<Series, &'static str> {
    let field = |key: &str| {
        obj.element_by_name(key)
            .ok()
            .and_then(|e| e.to_str().ok())
            .map(|s| s.trim().to_owned())
            .unwrap_or_default()
    };
    let number = |key: &str| {
        obj.element_by_name(key)
            .ok()
            .and_then(|e| e.to_int::<usize>().ok())
            .unwrap_or(0)
    };
    let dims = [number("Columns"), number("Rows"), number("NumberOfFrames")];
    if !(1..=8192).contains(&dims[0])
        || !(1..=8192).contains(&dims[1])
        || !(1..=10_000_000).contains(&dims[2])
    {
        return Err("dimensions");
    }
    let data = obj
        .element_by_name("PixelData")
        .map_err(|_| "video")?
        .value();
    let fragments = data.fragments().ok_or("video")?;
    let len = fragments.iter().map(Vec::len).sum::<usize>();
    if len > budget {
        return Err("limit");
    }
    let bytes = fragments.concat();
    if bytes.get(4..8) != Some(b"ftyp") {
        return Err("video");
    }
    let kind = field("Modality");
    let uid = field("SOPInstanceUID");
    let patient = field("PatientID");
    let date = field("StudyDate");
    let tags = [
        "Modality",
        "SeriesNumber",
        "NumberOfFrames",
        "Rows",
        "Columns",
        "PhotometricInterpretation",
        "CineRate",
    ]
    .into_iter()
    .map(|key| (key.into(), field(key)))
    .chain([(
        "TransferSyntaxUID".into(),
        obj.meta().transfer_syntax().to_owned(),
    )])
    .collect();
    Ok(Series {
        key: if uid.is_empty() {
            String::new()
        } else {
            json!([
                field("StudyInstanceUID"),
                field("SeriesInstanceUID"),
                uid,
                patient
            ])
            .to_string()
        },
        label: format!(
            "{} · {} · MP4",
            if kind == "ES" { "내시경" } else { &kind },
            field("SeriesNumber")
        ),
        study: study::Study {
            video: Some(bytes),
            subject: (!patient.is_empty()).then_some((patient, field("IssuerOfPatientID"))),
            date: study::date(&date),
            ..Default::default()
        },
        kind,
        tags,
        dims,
        window: [128., 256.],
        inverse: false,
        spacing: [1.; 3],
        calibrated: false,
        axes: [[0.; 3]; 3],
        stack: false,
        multi: true,
        slices: vec![],
    })
}

pub(super) fn frame_times(increments: Vec<f32>, count: usize) -> Vec<f32> {
    if increments.len() != count
        || increments.first() != Some(&0.)
        || increments
            .iter()
            .skip(1)
            .any(|v| !v.is_finite() || *v <= 0. || *v > 60000.)
    {
        return vec![];
    }
    let mut time = 0.;
    increments
        .into_iter()
        .map(|delta| {
            time += delta;
            time
        })
        .collect()
}
