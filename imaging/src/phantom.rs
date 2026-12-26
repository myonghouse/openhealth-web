use super::*;

/// Procedural teaching phantom. All shapes are synthetic, in millimetres.
pub(super) fn thorax(prior: bool) -> Series {
    let dims = [224, 176, 160];
    let spacing = [1.5, 1.5, 1.8];
    let mut slices = Vec::with_capacity(dims[2]);
    for k in 0..dims[2] {
        let z = (k as f32 - 80.) * spacing[2];
        let mut pixels = Vec::with_capacity(dims[0] * dims[1]);
        for j in 0..dims[1] {
            let y = (j as f32 - 88.) * spacing[1];
            for i in 0..dims[0] {
                let x = (i as f32 - 112.) * spacing[0];
                let a = x.abs();
                let torso = (x / 153.).powi(2) + (y / 108.).powi(2) + ((z + 24.) / 380.).powi(4);
                let mut v = -1000.;
                if torso < 1. {
                    v = if torso > 0.965 {
                        24.
                    } else if torso > 0.79 {
                        -92.
                    } else {
                        42.
                    };
                    let lung = ((a - 64.) / 56.).powi(2)
                        + ((y - 3.) / 76.).powi(2)
                        + ((z - 6.) / 117.).powi(2);
                    if lung < 1. {
                        v = -814. + lung * 50.;
                        let vessel = (y - 0.17 * z).abs() + (a - 36. - 0.31 * z.abs()).abs();
                        if vessel < 7. - z.abs() * 0.05 {
                            v = 80.
                        }
                    }
                    if ((x - 18.) / 46.).powi(2)
                        + ((y + 30.) / 41.).powi(2)
                        + ((z + 27.) / 57.).powi(2)
                        < 1.
                    {
                        v = 69.
                    }
                    if x * x + (y - 9.).powi(2) < 110. && z > 3. {
                        v = -965.
                    }
                    let level = (z - 0.19 * y + 0.1 * a + 126.).rem_euclid(22.) - 11.;
                    let ring = (((a / 127.).powi(2) + (y / 88.).powi(2)).sqrt() - 1.) * 96.;
                    let rib = ring * ring + level * level;
                    if rib < 29.
                        && z > -108. + y * 0.18
                        && z < 111. + y * 0.18
                        && (y > 0. || a > 16. + (-z - 40.).max(0.))
                    {
                        v = if rib > 11. { 1020. } else { 395. }
                    }
                    if y < -78. && y > -92. && a < 12. && z > -56. && z < 94. {
                        v = 720.
                    }
                    let disc = (z + 132.).rem_euclid(22.);
                    if disc < 18.
                        && ((x / 19.).powi(2) + ((y - 65.) / 15.).powi(2) < 1.
                            || (a < 5. && y > 78. && y < 102.)
                            || (a < 30. && (y - 80.).abs() < 4.))
                    {
                        v = 780.;
                        if x * x + (y - 78.).powi(2) < 39. {
                            v = 40.;
                        }
                    }
                    if (z - 102. - 0.12 * a).powi(2) + (y + 71. - 0.003 * a * a).powi(2) < 32.
                        && (9. ..110.).contains(&a)
                    {
                        v = 900.;
                    }
                    let hash = ((k * 7385609) ^ (j * 1934963) ^ (i * 8349271)) as u32;
                    v += ((hash.wrapping_mul(2654435761) >> 24) as f32 - 128.) * 0.18;
                }
                if (x + 67.).powi(2) + (y - 25.).powi(2) + z * z < if prior { 25. } else { 100. } {
                    v = 95.;
                }
                pixels.push(v);
            }
        }
        slices.push(Slice {
            padding: None,
            instance: k as i32,
            sop: String::new(),
            origin: Some([0., 0., z]),
            pixels,
            rgb: None,
        });
    }
    Series {
        key: if prior { "phantom-old" } else { "phantom" }.into(),
        study: study::Study {
            subject: Some(("phantom".into(), String::new())),
            date: if prior { "2025-01-01" } else { "2026-01-01" }.into(),
            ..Default::default()
        },
        kind: "CT".into(),
        label: if prior {
            "이전 흉부 모형 · 합성 CT"
        } else {
            "흉부 모형 · 합성 CT"
        }
        .into(),
        dims,
        spacing,
        axes: [[1., 0., 0.], [0., 1., 0.], [0., 0., 1.]],
        calibrated: true,
        stack: true,
        multi: false,
        inverse: false,
        window: [-500., 1600.],
        slices,
        tags: BTreeMap::from([
            ("Source".into(), "Synthetic phantom".into()),
            ("PixelSpacing".into(), "1.5 × 1.5".into()),
            ("SliceThickness".into(), "1.8".into()),
        ]),
    }
}

// Shared, deterministic Apple/WASM fixtures, separate from the longitudinal demo.
pub(super) fn modalities() -> Vec<Series> {
    let mut ct = thorax(false);
    ct.study.space = Some(("phantom".into(), "chest".into()));
    let make = |kind: &str,
                name: &str,
                dims: [usize; 3],
                spacing: V3,
                window: [f32; 2],
                sample: &dyn Fn(usize, usize, usize) -> f32| {
        let [w, h, d] = dims;
        let slices = (0..d)
            .map(|z| Slice {
                padding: None,
                instance: z as i32,
                sop: String::new(),
                origin: Some([0., 0., z as f32 * spacing[2] - 144.]),
                pixels: (0..w * h).map(|i| sample(i % w, i / w, z)).collect(),
                rgb: None,
            })
            .collect();
        Series {
            key: format!("phantom-{name}"),
            label: format!("합성 {name}"),
            kind: kind.into(),
            study: ct.study.clone(),
            dims,
            spacing,
            window,
            slices,
            axes: ct.axes,
            calibrated: true,
            stack: false,
            multi: false,
            inverse: false,
            tags: BTreeMap::from([("Source".into(), "Synthetic phantom".into())]),
        }
    };
    let mut pet = make(
        "PT",
        "PET",
        [112, 88, 80],
        [3., 3., 3.6],
        [4., 8.],
        &|x, y, z| {
            let r = (x as f32 - 33.5).powi(2)
                + (y as f32 - 52.).powi(2)
                + ((z as f32 - 40.) * 1.2).powi(2);
            let h = (x as f32 - 62.).powi(2) + (y as f32 - 29.).powi(2) + (z as f32 - 36.).powi(2);
            7.8 * (-r / 20.).exp() + 3.5 * (-h / 100.).exp()
        },
    );
    pet.tags.insert("Units".into(), "GML".into());
    pet.tags.insert("SUVType".into(), "BW".into());
    let mut dx = make(
        "DX",
        "X-ray · AP",
        [224, 160, 1],
        [1.5, 1.8, 1.],
        [0.5, 1.],
        &|x, y, _| {
            (0..176)
                .map(|i| (ct.at(x, i, 159 - y) + 1000.).max(0.))
                .sum::<f32>()
                / 180000.
        },
    );
    dx.tags.insert("ViewPosition".into(), "AP".into());
    dx.tags
        .insert("VOILUTFunction".into(), "LINEAR_EXACT".into());
    let mr = |post: bool| {
        let mut s = make(
            "MR",
            if post { "MRA" } else { "MR · 기준" },
            [160, 160, 80],
            [1., 1., 1.6],
            [450., 900.],
            &|i, j, k| {
                let (x, y, z) = (i as f32 - 80., j as f32 - 80., k as f32 - 40.);
                if (x * x + y * y) / 5000. + z * z / 1700. > 1. {
                    return 0.;
                }
                let branch = (x.abs() - 0.64 * (-y).max(0.) - 4. * (y / 12.).sin().abs()).abs();
                let radius = branch * branch + (z - 6. * (y / 24.).sin()).powi(2);
                let base = 130. + (x * 0.22 + y * 0.17 + z * 0.25).cos() * 40.;
                if post && radius < if y > 0. { 13. } else { 6. } {
                    base + 680.
                } else {
                    base
                }
            },
        );
        s.study.space = Some(("phantom".into(), "vessels".into()));
        if post {
            s.tags.insert("AngioFlag".into(), "Y".into());
        }
        s
    };
    let post = mr(true);
    let pre = mr(false);
    vec![ct, pet, dx, post, pre]
}
