// Adapter for the repository's Z-Anatomy GLB. Bake the node hierarchy once so the
// same vertex/index buffers can be uploaded to WebGL or Metal.
use glam::{Mat4, Quat, Vec3};
use serde::{Deserialize, Serialize};
const INVALID: &str = "anatomy";
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Scene {
    #[serde(default)]
    scene: usize,
    scenes: Vec<Roots>,
    nodes: Vec<Node>,
    meshes: Vec<Mesh>,
    #[serde(default)]
    materials: Vec<Material>,
    accessors: Vec<Accessor>,
    buffer_views: Vec<View>,
}
#[derive(Deserialize)]
struct Roots {
    nodes: Vec<usize>,
}
#[derive(Deserialize)]
struct Node {
    #[serde(default)]
    name: String,
    mesh: Option<usize>,
    matrix: Option<[f32; 16]>,
    translation: Option<[f32; 3]>,
    scale: Option<[f32; 3]>,
    rotation: Option<[f32; 4]>,
    #[serde(default)]
    children: Vec<usize>,
}
#[derive(Deserialize)]
struct Mesh {
    primitives: Vec<Primitive>,
}
#[derive(Deserialize)]
struct Material {
    name: String,
}
#[derive(Deserialize)]
struct Primitive {
    mode: Option<u32>,
    attributes: Attributes,
    indices: usize,
    material: Option<usize>,
}
#[derive(Deserialize)]
struct Attributes {
    #[serde(rename = "POSITION")]
    position: usize,
    #[serde(rename = "NORMAL")]
    normal: usize,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Accessor {
    #[serde(rename = "type")]
    format: String,
    buffer_view: usize,
    count: usize,
    component_type: u32,
    #[serde(default)]
    byte_offset: usize,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct View {
    #[serde(default)]
    byte_offset: usize,
    byte_length: usize,
    byte_stride: Option<usize>,
}
fn u32_at(b: &[u8], p: usize) -> Result<usize, String> {
    Ok(u32::from_le_bytes(b.get(p..p + 4).ok_or(INVALID)?.try_into().unwrap()) as usize)
}
impl Scene {
    fn accessor<'a>(
        &self,
        b: &'a [u8],
        key: usize,
        vector: bool,
    ) -> Result<(&'a [u8], usize), String> {
        let a = self.accessors.get(key).ok_or(INVALID)?;
        let v = self.buffer_views.get(a.buffer_view).ok_or(INVALID)?;
        if a.format != if vector { "VEC3" } else { "SCALAR" } {
            return Err(INVALID.into());
        }
        let size = match (a.component_type, vector) {
            (5121, false) => 1,
            (5126, true) => 12,
            (5123, false) => 2,
            (5125, false) => 4,
            _ => return Err(INVALID.into()),
        };
        if v.byte_stride.unwrap_or(size) != size {
            return Err(INVALID.into());
        }
        let view = b
            .get(v.byte_offset..)
            .and_then(|x| x.get(..v.byte_length))
            .ok_or(INVALID)?;
        Ok((
            view.get(a.byte_offset..)
                .and_then(|x| x.get(..a.count.checked_mul(size)?))
                .ok_or(INVALID)?,
            size,
        ))
    }
}
fn layer(name: &str) -> usize {
    match name {
        "Fascia" => 5,
        "Cartilage" => 2,
        "Unassigned" => 4,
        "Ligament" | "Tendon" | "Bursa" | "Articular capsule" => 3,
        "Dentine" | "Teeth" | "Teeth-roots" => 0,
        s if s.starts_with("Bone") || s.starts_with("Suture") => 0,
        "Internal rotator"
        | "External rotation"
        | "Flexion"
        | "Extension"
        | "Orbicularis/Constrictor"
        | "Depressor"
        | "Levator"
        | "Phonation"
        | "Ingestion"
        | "Abductor"
        | "Biarticular"
        | "Masticator"
        | "Adductor"
        | "Superficial"
        | "Extensor extremities"
        | "Extension hand/foot"
        | "Flexion hand/foot"
        | "Flexion fingers"
        | "Trapezius"
        | "Diaphragm" => 1,
        _ => 4,
    }
}
fn vec3(raw: &[u8]) -> Vec3 {
    Vec3::from_array(std::array::from_fn(|i| {
        f32::from_le_bytes(raw[i * 4..i * 4 + 4].try_into().unwrap())
    }))
}
#[derive(Serialize)]
struct Header<'a> {
    vertices: usize,
    parts: Vec<Part<'a>>,
}
#[derive(Serialize)]
struct Part<'a> {
    name: &'a str,
    material: &'a str,
    node: usize,
    layer: usize,
    first: usize,
    count: usize,
    center: [f32; 3],
    size: f32,
    min: [f32; 3],
    max: [f32; 3],
}
struct Batch<'a> {
    transform: Mat4,
    normal: Mat4,
    mirrored: bool,
    pos: &'a [u8],
    norm: &'a [u8],
    tri: &'a [u8],
    size: usize,
}
impl Node {
    fn local(&self) -> Result<Mat4, String> {
        if let Some(matrix) = self.matrix {
            if self.translation.is_some() || self.rotation.is_some() || self.scale.is_some() {
                return Err(INVALID.into());
            }
            return Ok(Mat4::from_cols_array(&matrix));
        }
        let rotation = Quat::from_array(self.rotation.unwrap_or([0., 0., 0., 1.]));
        if !rotation.is_finite() || rotation.length_squared() < 1e-12 {
            return Err(INVALID.into());
        }
        Ok(Mat4::from_scale_rotation_translation(
            self.scale.unwrap_or([1.; 3]).into(),
            rotation.normalize(),
            self.translation.unwrap_or([0.; 3]).into(),
        ))
    }
}
pub fn assemble(data: &[u8]) -> Result<Vec<u8>, String> {
    if data.len() > 64 << 20
        || !data.starts_with(b"glTF")
        || u32_at(data, 4)? != 2
        || u32_at(data, 8)? != data.len()
        || data.get(16..20) != Some(b"JSON")
    {
        return Err(INVALID.into());
    }
    let offset = 20 + u32_at(data, 12)?.min(data.len());
    let scene: Scene =
        serde_json::from_slice(data.get(20..offset).ok_or(INVALID)?).map_err(|_| INVALID)?;
    if data.get(offset + 4..offset + 8) != Some(b"BIN\0") {
        return Err(INVALID.into());
    }
    let b = data
        .get(offset + 8..)
        .and_then(|buf| buf.get(..u32_at(data, offset).ok()?))
        .ok_or(INVALID)?;
    let mut stack: Vec<_> = scene
        .scenes
        .get(scene.scene)
        .ok_or(INVALID)?
        .nodes
        .iter()
        .map(|&i| (i, Mat4::IDENTITY))
        .collect();
    let mut seen = vec![false; scene.nodes.len()];
    let mut header = Header {
        vertices: 0,
        parts: vec![],
    };
    let mut indices = 0;
    let mut batches = Vec::new();
    // Compute exact world bounds and byte counts before allocating the shared
    // output. No temporary multi-megabyte vertex/index buffers or final copy.
    while let Some((i, parent)) = stack.pop() {
        let node = scene.nodes.get(i).ok_or(INVALID)?;
        if seen[i] {
            return Err(INVALID.into());
        }
        seen[i] = true;
        let transform = parent * node.local()?;
        stack.extend(node.children.iter().map(|&j| (j, transform)));
        let Some(mesh) = node.mesh else { continue };
        let det = transform.determinant();
        if !det.is_finite() || det == 0. {
            return Err(INVALID.into());
        }
        let normal = transform.inverse().transpose();
        if !normal.is_finite() {
            return Err(INVALID.into());
        }
        for primitive in &scene.meshes.get(mesh).ok_or(INVALID)?.primitives {
            let attr = &primitive.attributes;
            let (pos, _) = scene.accessor(b, attr.position, true)?;
            let (norm, _) = scene.accessor(b, attr.normal, true)?;
            let (tri, size) = scene.accessor(b, primitive.indices, false)?;
            let count = tri.len() / size;
            if primitive.mode.unwrap_or(4) != 4
                || pos.len() != norm.len()
                || pos.is_empty()
                || tri.is_empty()
                || !count.is_multiple_of(3)
                || batches.len() >= 4095
                || header.vertices + pos.len() / 12 * 20 > 100 << 20
                || indices + count * 4 > 100 << 20
            {
                return Err(INVALID.into());
            }
            let material = match primitive.material {
                Some(id) => scene.materials.get(id).ok_or(INVALID)?.name.as_str(),
                None => "Unassigned",
            };
            let (mut low, mut high) = (Vec3::splat(f32::INFINITY), Vec3::splat(f32::NEG_INFINITY));
            for p in pos.as_chunks::<12>().0 {
                let point = transform.transform_point3(vec3(p));
                if !point.is_finite() {
                    return Err(INVALID.into());
                }
                low = low.min(point);
                high = high.max(point);
            }
            let size_world = (high - low).max_element();
            if !size_world.is_finite() {
                return Err(INVALID.into());
            }
            header.parts.push(Part {
                name: &node.name,
                material,
                node: i,
                layer: layer(material),
                first: indices / 4,
                count,
                min: low.to_array(),
                max: high.to_array(),
                center: (low * 0.5 + high * 0.5).to_array(),
                size: size_world,
            });
            header.vertices += pos.len() / 12 * 20;
            indices += count * 4;
            batches.push(Batch {
                transform,
                normal,
                mirrored: det < 0.,
                pos,
                norm,
                tri,
                size,
            });
        }
    }
    if batches.is_empty() {
        return Err(INVALID.into());
    }
    let meta = serde_json::to_vec(&header).map_err(|_| INVALID)?;
    let start = (meta.len() + 7) & !3;
    let mut out = Vec::with_capacity(start + header.vertices + indices);
    out.extend_from_slice(&(meta.len() as u32).to_le_bytes());
    out.extend_from_slice(&meta);
    out.resize(start, 0);
    for (id, batch) in batches.iter().enumerate() {
        for (p, n) in batch
            .pos
            .as_chunks::<12>()
            .0
            .iter()
            .zip(batch.norm.as_chunks::<12>().0)
        {
            let point = batch.transform.transform_point3(vec3(p));
            let raw = batch.normal.transform_vector3(vec3(n));
            if !raw.is_finite() {
                return Err(INVALID.into());
            }
            let normal = raw.normalize_or_zero();
            let mut vertex = [0; 20];
            vertex[..4].copy_from_slice(&point.x.to_le_bytes());
            vertex[4..8].copy_from_slice(&point.y.to_le_bytes());
            vertex[8..12].copy_from_slice(&point.z.to_le_bytes());
            vertex[12..15].copy_from_slice(&normal.to_array().map(|f| (f * 127.) as i8 as u8));
            vertex[16..].copy_from_slice(&(id as u32).to_le_bytes());
            out.extend_from_slice(&vertex);
        }
    }
    let mut base = 0u32;
    for batch in batches {
        let n = (batch.pos.len() / 12) as u32;
        // Mirrored instances reverse winding exactly once, after composing all ancestors.
        match batch.size {
            1 => write_faces::<3>(&mut out, &batch, base, n)?,
            2 => write_faces::<6>(&mut out, &batch, base, n)?,
            _ => write_faces::<12>(&mut out, &batch, base, n)?,
        }
        base += n;
    }
    Ok(out)
}

fn write_faces<const BYTES: usize>(
    out: &mut Vec<u8>,
    batch: &Batch,
    base: u32,
    n: u32,
) -> Result<(), String> {
    for face in batch.tri.as_chunks::<BYTES>().0 {
        let read = |i: usize| {
            let k = i * (BYTES / 3);
            match BYTES {
                3 => face[k] as u32,
                6 => u16::from_le_bytes([face[k], face[k + 1]]) as u32,
                _ => u32::from_le_bytes(face[k..k + 4].try_into().unwrap()),
            }
        };
        let (a, b, c) = (read(0), read(1), read(2));
        if a.max(b).max(c) >= n {
            return Err(INVALID.into());
        }
        let (b, c) = if batch.mirrored { (c, b) } else { (b, c) };
        let mut bytes = [0; 12];
        bytes[..4].copy_from_slice(&(a + base).to_le_bytes());
        bytes[4..8].copy_from_slice(&(b + base).to_le_bytes());
        bytes[8..].copy_from_slice(&(c + base).to_le_bytes());
        out.extend_from_slice(&bytes);
    }
    Ok(())
}
