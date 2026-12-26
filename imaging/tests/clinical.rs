use openhealth_imaging::Imaging;
use serde_json::{json, Value};
use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, ZipWriter};

fn element((g, e): (u16, u16), vr: &str, mut data: Vec<u8>) -> Vec<u8> {
    if !data.len().is_multiple_of(2) {
        data.push(if vr == "UI" { 0 } else { b' ' })
    }
    let mut b = g.to_le_bytes().to_vec();
    b.extend(e.to_le_bytes());
    b.extend(vr.as_bytes());
    if matches!(vr, "OB" | "OW") {
        b.extend([0, 0]);
        b.extend((data.len() as u32).to_le_bytes());
    } else {
        b.extend((data.len() as u16).to_le_bytes())
    }
    b.extend(data);
    b
}
fn ct(z: i32, patient: &str) -> Vec<u8> {
    let mut file = vec![0; 128];
    file.extend(b"DICM");
    let tag = |g, e, vr, s: &str| element((g, e), vr, s.as_bytes().to_vec());
    let sop = "1.2.840.10008.5.1.4.1.1.2";
    let id = format!("1.2.3.4.{}", z + 1);
    let meta = [
        element((2, 1), "OB", vec![0, 1]),
        tag(2, 2, "UI", sop),
        tag(2, 3, "UI", &id),
        tag(2, 16, "UI", "1.2.840.10008.1.2.1"),
        tag(2, 18, "UI", "1.2.3.4"),
    ]
    .concat();
    file.extend(element(
        (2, 0),
        "UL",
        (meta.len() as u32).to_le_bytes().to_vec(),
    ));
    file.extend(meta);
    file.extend(
        [
            tag(8, 0x16, "UI", sop),
            tag(8, 0x18, "UI", &id),
            tag(8, 0x60, "CS", "CT"),
            tag(0x10, 0x20, "LO", patient),
            tag(0x20, 0xd, "UI", "1.2.3"),
            tag(0x20, 0xe, "UI", "1.2.3.4"),
            tag(0x20, 0x13, "IS", &(100 - z).to_string()),
            tag(0x20, 0x32, "DS", &format!("0\\0\\{z}")),
            tag(0x20, 0x37, "DS", "1\\0\\0\\0\\1\\0"),
            element((0x28, 2), "US", vec![1, 0]),
            tag(0x28, 4, "CS", "MONOCHROME2"),
            element((0x28, 0x10), "US", vec![3, 0]),
            element((0x28, 0x11), "US", vec![3, 0]),
            tag(0x28, 0x30, "DS", "2\\0.5"),
        ]
        .concat(),
    );
    for (id, v) in [(0x100, 16), (0x101, 12), (0x102, 11), (0x103, 1)] {
        file.extend(element((0x28, id), "US", vec![v, 0]));
    }
    file.extend(tag(0x28, 0x1052, "DS", "-10"));
    file.extend(tag(0x28, 0x1053, "DS", "2"));
    let mut values = [0x0fffu16; 9];
    values[4] = z as u16 * 100;
    file.extend(element(
        (0x7fe0, 16),
        "OW",
        values.into_iter().flat_map(u16::to_le_bytes).collect(),
    ));
    file
}
fn get(s: &mut Imaging, cmd: Value) -> Value {
    serde_json::from_slice(&s.execute(&cmd.to_string(), &[]).unwrap()).unwrap()
}
fn add(s: &mut Imaging, b: &[u8]) {
    s.execute(r#"{"op":"add"}"#, b).unwrap();
}
#[test]
fn archive_sort_scale_geometry_and_export() {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for z in [4, 0, 2] {
        zip.start_file(format!("{z}.dcm"), SimpleFileOptions::default())
            .unwrap();
        zip.write_all(&ct(z, "synthetic-id")).unwrap();
    }
    let mut s = Imaging::new();
    add(&mut s, &zip.finish().unwrap().into_inner());
    add(&mut s, b"readme");
    let cat = get(&mut s, json!({"op":"catalog"}));
    assert_eq!(cat["skipped"], 1);
    assert_eq!(cat["series"][0]["spacing"], json!([0.5, 2.0, 2.0]));
    assert!(!cat.to_string().contains("synthetic-id"));
    let vals = get(
        &mut s,
        json!({"op":"measure","plane":"axial","index":1,"points":[[1,1],[2,1],[2,2]],"mode":"circle"}),
    );
    assert_eq!(vals["value"], 390.);
    assert_eq!(vals["length"], 0.5);
    assert_eq!(vals["angle"], 90.);
    assert_eq!(vals["roi"]["count"], 3);
    for (plane, x, y, expected) in [
        ("coronal", 1, 0, 790.),
        ("sagittal", 1, 2, -10.),
        ("axial", 0, 0, -12.),
    ] {
        let v = get(
            &mut s,
            json!({"op":"measure","plane":plane,"index":1,"points":[[x,y]]}),
        );
        assert_eq!(v["value"], expected);
    }
    let stats = get(
        &mut s,
        json!({"op":"stats","mask":true,"threshold":100,"upper":500}),
    );
    assert_eq!(stats["count"], 1);
    assert_eq!(stats["ml"], 0.002);
    let stl = s
        .execute(r#"{"op":"stl","threshold":100,"upper":500}"#, &[])
        .unwrap();
    let n = u32::from_le_bytes(stl[80..84].try_into().unwrap());
    assert_eq!(n, 8);
    assert_eq!(stl.len(), 84 + 50 * n as usize);
}
#[test]
fn irregular_stacks_stay_in_2d_and_subjects_stay_separate() {
    let mut s = Imaging::new();
    for z in [0, 2, 5] {
        add(&mut s, &ct(z, "A"))
    }
    add(&mut s, &ct(3, "B"));
    let cat = get(&mut s, json!({"op":"catalog"}));
    assert_eq!(cat["series"].as_array().unwrap().len(), 2);
    assert_eq!(cat["series"][0]["stack"], false);
    assert_eq!(
        s.execute(
            r#"{"op":"render","plane":"volume","size":64,"width":400}"#,
            &[]
        )
        .unwrap_err(),
        "geometry"
    );
    assert_eq!(
        s.execute(
            r#"{"op":"render","plane":"axial","index":2,"width":400}"#,
            &[]
        )
        .unwrap()
        .len(),
        36
    );
    assert_eq!(
        s.execute(
            r#"{"op":"render","plane":"axial","index":3,"width":400}"#,
            &[]
        )
        .unwrap_err(),
        "slice"
    );
}

#[test]
fn surface_cache_follows_selection_and_clear() {
    let mut s = Imaging::new();
    for z in [0, 2, 4] {
        add(&mut s, &ct(z, "A"))
    }
    get(&mut s, json!({"op":"catalog"}));
    let command = r#"{"op":"stl","threshold":100,"upper":500}"#;
    let full = s.execute(command, &[]).unwrap();
    let smooth = s
        .execute(
            r#"{"op":"stl","threshold":100,"upper":500,"smooth":1}"#,
            &[],
        )
        .unwrap();
    assert_ne!(full, smooth);
    assert_eq!(
        s.execute(r#"{"op":"stl","threshold":1500,"upper":1550}"#, &[])
            .unwrap_err(),
        "no_surface"
    );
    assert_eq!(s.execute(command, &[]).unwrap(), full);
    get(&mut s, json!({"op":"clear"}));
    assert_eq!(s.execute(command, &[]).unwrap_err(), "empty");
}

#[test]
fn segmentation_is_aligned_with_source_voxels() {
    let mut s = Imaging::new();
    for z in [0, 2, 4] {
        add(&mut s, &ct(z, "sample"))
    }
    get(&mut s, json!({"op":"catalog"}));
    let mut mask = [0; 27];
    mask[13] = 1;
    assert!(s.execute(r#"{"op":"segment"}"#, &mask[..25]).is_err());
    s.execute(r#"{"op":"segment"}"#, &mask).unwrap();
    let stats = get(&mut s, json!({"op":"stats","segmented":true}));
    assert_eq!(stats["count"], 1);
    assert_eq!(stats["mean"], 390.);
    let stl = s.execute(r#"{"op":"stl","segmented":true}"#, &[]).unwrap();
    assert_eq!(stl.len(), 84 + 8 * 50);
    let image = s
        .execute(
            r#"{"op":"render","plane":"coronal","width":1200,"index":1,"segmented":true}"#,
            &[],
        )
        .unwrap();
    assert!(image[16] > image[17]);
}

#[test]
fn rejects_an_unexpected_pacs_instance() {
    let mut s = Imaging::new();
    let frame = ct(0, "synthetic");
    let command = r#"{"op":"add","expected":["1.2.3","1.2.3.4","1.2.3.4.9"]}"#;
    assert_eq!(s.execute(command, &frame).unwrap_err(), "identity");
    assert_eq!(
        s.execute(r#"{"op":"catalog"}"#, &[]).unwrap_err(),
        "unsupported"
    );
}

#[test]
fn profile_heat_and_surface_share_the_same_region() {
    let mut s = Imaging::new();
    for z in [4, 0, 2] {
        add(&mut s, &ct(z, "A"))
    }
    get(&mut s, json!({"op":"catalog"}));
    for shape in ["ellipse", "rect", "polygon"] {
        let points = if shape == "polygon" {
            json!([[1, 1], [2, 1], [2, 2], [1, 2]])
        } else {
            json!([[1, 1], [2, 2]])
        };
        let mut cmd = json!({"op":"profile","region":{"shape":shape,"points":points,"first":0,"last":2},"threshold":300,"upper":500,"width":1000,"opacity":1,"mode":"band","index":1});
        let profile = get(&mut s, cmd.clone());
        assert_eq!(profile["frames"][1]["mean"], 390.);
        assert_eq!(profile["area"], 1.);
        assert_eq!(profile["selected"], 1);
        assert!((profile["ml"].as_f64().unwrap() - 0.002).abs() < 1e-7);
        cmd["op"] = json!("review");
        let rgba = s.execute(&cmd.to_string(), &[]).unwrap();
        assert_eq!(&rgba[16..20], &[251, 65, 66, 255]);
        assert_eq!(rgba[0], rgba[1]);
        cmd["op"] = json!("roi_stl");
        assert_eq!(s.execute(&cmd.to_string(), &[]).unwrap().len(), 84 + 8 * 50);
        cmd["region"]["last"] = json!(3);
        assert_eq!(s.execute(&cmd.to_string(), &[]).unwrap_err(), "region");
    }
}
#[test]
fn staged_comparison_keeps_indices_and_never_leaks_patient_identity() {
    let mut s = Imaging::new();
    add(&mut s, &ct(0, "private-001"));
    let initial = get(&mut s, json!({"op":"catalog"}));
    let prior = |s: &mut Imaging, data: &[u8]| {
        get(s, json!({"op":"history_begin"}));
        s.execute(r#"{"op":"history_add"}"#, data).unwrap();
        s.execute(r#"{"op":"history_commit"}"#, &[])
    };
    assert_eq!(prior(&mut s, b"x").unwrap_err(), "unsupported");
    assert_eq!(
        prior(&mut s, &ct(0, "private-001")).unwrap_err(),
        "duplicate"
    );
    let result: Value =
        serde_json::from_slice(&prior(&mut s, &ct(1, "private-002")).unwrap()).unwrap();
    assert_eq!(initial["series"][0], result["series"][0]);
    assert_ne!(
        result["series"][0]["subject"],
        result["series"][1]["subject"]
    );
    assert!(!result.to_string().contains("private-"));
}

#[test]
fn paired_sampling_and_modality_guards() {
    let mut s = Imaging::new();
    let c = get(&mut s, json!({"op":"modalities"}));
    assert_eq!(c["series"][0]["peers"], json!([1]));
    assert_eq!(c["series"][1]["unit"], "SUV BW");
    assert_eq!(c["series"][2]["stack"], false);
    assert_eq!(c["series"][3]["peers"], json!([4]));
    let probe = json!({"op":"measure","peer":1,"index":80,"plane":"axial","points":[[67,104]]});
    let m = get(&mut s, probe);
    let roi = get(
        &mut s,
        json!({"op":"measure","mode":"circle","peer":1,"index":80,"plane":"axial","points":[[67,104],[71,104]]}),
    );
    assert_eq!(roi["pairedRoi"]["count"], roi["roi"]["count"]);
    assert!(roi["pairedRoi"]["max"].as_f64().unwrap() > 7.6);
    assert!((m["pairedValue"].as_f64().unwrap() - 7.7031).abs() < 0.01);
    let m = get(
        &mut s,
        json!({"op":"measure","peer":1,"index":159,"plane":"axial","points":[[67,104]]}),
    );
    assert!(m["pairedValue"].is_null());
    let mut cmd = json!({"op":"render","plane":"axial","peer":1,"floor":0,"ceiling":8,"blend":0.8,"index":80,"center":-500,"width":1600});
    let image = s.execute(&cmd.to_string(), &[]).unwrap();
    assert_eq!(image.len(), 224 * 176 * 4);
    let k = 4 * (104 * 224 + 67);
    assert!(image[k] > image[k + 2]);
    cmd["peer"] = json!(4);
    assert_eq!(
        s.execute(&cmd.to_string(), &[]).unwrap_err(),
        "registration"
    );
    cmd["series"] = json!(3);
    cmd["index"] = json!(40);
    cmd["width"] = json!(900);
    cmd["center"] = json!(450);
    let sub = s.execute(&cmd.to_string(), &[]).unwrap();
    assert_eq!(sub[4 * (80 * 160 + 40)], 0);
    assert!(sub[4 * (80 * 160 + 80)] > 180);
}

#[test]
fn slab_bounds_and_window_functions() {
    let mut s = Imaging::new();
    for z in 0..3 {
        add(&mut s, &ct(z, "A"));
    }
    get(&mut s, json!({"op":"catalog"}));
    let mut cmd = json!({"op":"render","plane":"axial","radius":1,"index":1,"projection":"max","center":190,"width":400,"voi":"LINEAR_EXACT"});
    for (mode, want) in [("max", 255), ("min", 0), ("mean", 128)] {
        cmd["projection"] = json!(mode);
        assert_eq!(s.execute(&cmd.to_string(), &[]).unwrap()[16], want);
    }
    cmd["index"] = json!(0);
    assert_eq!(s.execute(&cmd.to_string(), &[]).unwrap()[16], 64);
    cmd["radius"] = json!(0);
    cmd["center"] = json!(-10);
    cmd["width"] = json!(0.3);
    for v in ["LINEAR_EXACT", "SIGMOID"] {
        cmd["voi"] = json!(v);
        assert_eq!(s.execute(&cmd.to_string(), &[]).unwrap()[16], 128);
    }
    cmd["voi"] = json!("LINEAR");
    assert_eq!(s.execute(&cmd.to_string(), &[]).unwrap_err(), "window");
}

#[test]
fn detector_only_spacing_is_not_patient_calibration() {
    let mut file = ct(0, "A");
    let i = file.windows(2).position(|s| s == b"CT").unwrap();
    file[i..i + 2].copy_from_slice(b"DX");
    let i = file.windows(4).position(|s| s == [40, 0, 48, 0]).unwrap();
    file[i..i + 4].copy_from_slice(&[24, 0, 0x64, 0x11]);
    let mut s = Imaging::new();
    add(&mut s, &file);
    let c = get(&mut s, json!({"op":"catalog"}));
    assert_eq!(c["series"][0]["radiograph"], true);
    assert_eq!(c["series"][0]["calibrated"], false);
    let m = get(
        &mut s,
        json!({"op":"measure","plane":"axial","points":[[0,0],[2,0]]}),
    );
    assert_eq!(m["unit"], "px");
    assert_eq!(m["length"], 2.);
}

#[test]
fn all_orthogonal_slabs_agree_with_the_source_planes() {
    let mut s = Imaging::new();
    for z in 0..3 {
        add(&mut s, &ct(z, "A"));
    }
    get(&mut s, json!({"op":"catalog"}));
    for plane in ["axial", "coronal", "sagittal"] {
        let mut command =
            json!({"op":"render","plane":plane,"center":190,"width":410,"voi":"LINEAR_EXACT"});
        let frames: Vec<Vec<u8>> = (0..3)
            .map(|i| {
                command["index"] = json!(i);
                s.execute(&command.to_string(), &[]).unwrap()
            })
            .collect();
        for mode in ["max", "min", "mean"] {
            command["index"] = json!(1);
            command["radius"] = json!(1);
            command["projection"] = json!(mode);
            let projected = s.execute(&command.to_string(), &[]).unwrap();
            for (i, &value) in projected.iter().enumerate() {
                let samples = frames.iter().map(|f| f[i]);
                let expected = match mode {
                    "max" => samples.max().unwrap(),
                    "min" => samples.min().unwrap(),
                    _ => (samples.map(u16::from).sum::<u16>() / 3) as u8,
                };
                assert!(value.abs_diff(expected) <= 1, "{plane} {mode} {i}");
            }
        }
    }
}

#[test]
fn atlas_bakes_parent_reflection_and_active_scene() {
    let scene = json!({
      "asset":{"version":"2.0"},"scene":1,"scenes":[{"nodes":[]},{"nodes":[0]}],
      "nodes":[{"matrix":[-1,0,0,0,0,1,0,0,0,0,1,0,4,0,0,1],"children":[1]},
       {"mesh":0,"name":"Test","translation":[1,0,0]}],
      "meshes":[{"primitives":[{"attributes":{"POSITION":0,"NORMAL":1},"indices":2}]}],
      "bufferViews":[{"byteLength":36},{"byteOffset":36,"byteLength":36},{"byteOffset":72,"byteLength":3}],
      "accessors":[{"componentType":5126,"count":3,"type":"VEC3","bufferView":0},
        {"componentType":5126,"count":3,"type":"VEC3","bufferView":1},
        {"componentType":5121,"count":3,"type":"SCALAR","bufferView":2}]
    });
    let mut header = serde_json::to_vec(&scene).unwrap();
    header.resize(header.len().next_multiple_of(4), 32);
    let mut data: Vec<u8> = [
        0f32, 0., 0., 1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 1., 0., 0., 1.,
    ]
    .into_iter()
    .flat_map(f32::to_le_bytes)
    .collect();
    data.extend([0, 1, 2, 0]);
    let mut glb = b"glTF".to_vec();
    for w in [
        2,
        28 + header.len() as u32 + data.len() as u32,
        header.len() as u32,
    ] {
        glb.extend(w.to_le_bytes());
    }
    glb.extend(b"JSON");
    glb.extend(header);
    glb.extend((data.len() as u32).to_le_bytes());
    glb.extend([66, 73, 78, 0]);
    glb.extend(data);
    let buf = Imaging::new().execute(r#"{"op":"anatomy"}"#, &glb).unwrap();
    let length = u32::from_le_bytes(buf[..4].try_into().unwrap()) as usize;
    let meta: Value = serde_json::from_slice(&buf[4..4 + length]).unwrap();
    assert_eq!(meta["parts"][0]["min"], json!([2., 0., 0.]));
    assert_eq!(meta["parts"][0]["max"], json!([3., 1., 0.]));
    let faces = buf[buf.len() - 12..]
        .as_chunks::<4>()
        .0
        .iter()
        .copied()
        .map(u32::from_le_bytes)
        .collect::<Vec<_>>();
    assert_eq!(faces, [0, 2, 1]);
}

#[test]
fn segmentation_survives_switches_and_rejects_failed_replacements() {
    let mut engine = Imaging::new();
    for patient in ["a", "b"] {
        for z in [0, 2, 4] {
            add(&mut engine, &ct(z, patient));
        }
    }
    let cat = get(&mut engine, json!({"op":"catalog"}));
    assert_eq!(cat["series"].as_array().unwrap().len(), 2);
    let mut first = [0; 27];
    first[13] = 1;
    let mut second = first;
    second[14] = 1;
    engine
        .execute(r#"{"op":"segment","series":0}"#, &first)
        .unwrap();
    engine
        .execute(r#"{"op":"segment","series":1}"#, &second)
        .unwrap();
    assert!(engine
        .execute(r#"{"op":"segment","series":0}"#, &[2; 27])
        .is_err());
    assert_eq!(
        engine
            .execute(r#"{"op":"segment_bytes","series":0}"#, &[])
            .unwrap(),
        first
    );
    assert_eq!(
        engine
            .execute(
                r#"{"op":"segment_bytes","series":1,"start":1,"end":1}"#,
                &[]
            )
            .unwrap(),
        second[9..18]
    );
    for series in [0, 1, 0] {
        let stats = get(
            &mut engine,
            json!({"op":"stats","series":series,"segmented":true}),
        );
        assert_eq!(stats["count"], series + 1);
        assert!(engine
            .execute(
                &json!({"op":"stl","series":series,"segmented":true}).to_string(),
                &[]
            )
            .is_ok());
    }
    get(&mut engine, json!({"op":"clear_segment","series":1}));
    assert_eq!(
        engine
            .execute(r#"{"op":"segment_bytes","series":1}"#, &[])
            .unwrap_err(),
        "mask"
    );
    assert_eq!(
        engine
            .execute(r#"{"op":"segment_bytes","series":0}"#, &[])
            .unwrap(),
        first
    );
}
