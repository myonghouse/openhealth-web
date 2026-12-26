// Marching Cubes edge order and tables from the OpenHealth mesh generator.
// The mesh remains inside the imaging session for rotation and export.
use super::*;
use tables::{EDGE_TABLE, TRI_TABLE};
const CORNERS: [[usize; 3]; 8] = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [1, 1, 1],
    [0, 1, 1],
];
const EDGES: [[usize; 2]; 12] = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 4],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
];
impl Series {
    pub(super) fn surface(&self, c: mesh::Key) -> Result<mesh::Mesh, String> {
        let end = c.end;
        let step = c.stride;
        if !self.stack || c.start >= end {
            return Err("geometry".into());
        }
        let mut faces = Vec::new();
        for z in (c.start..end).step_by(step) {
            for y in (0..self.dims[1] - 1).step_by(step) {
                for x in (0..self.dims[0] - 1).step_by(step) {
                    let pos = [x, y, z];
                    let lengths = [
                        step.min(self.dims[0] - 1 - x),
                        step.min(self.dims[1] - 1 - y),
                        step.min(end - z),
                    ];
                    let values = CORNERS.map(|[i, j, k]| {
                        self.at(x + i * lengths[0], y + j * lengths[1], z + k * lengths[2])
                    });
                    let mut mask = 0;
                    for (i, v) in values.iter().enumerate() {
                        if *v < c.threshold || *v > c.upper {
                            mask |= 1 << i
                        }
                    }
                    let flags = EDGE_TABLE[mask];
                    if flags == 0 {
                        continue;
                    }
                    let mut vertices = [[0.; 3]; 12];
                    for (edge, [i, j]) in EDGES.into_iter().enumerate() {
                        if flags & (1 << edge) == 0 {
                            continue;
                        }
                        let a = values[i];
                        let b = values[j];
                        let iso = if a > c.upper || b > c.upper {
                            c.upper
                        } else {
                            c.threshold
                        };
                        let t = ((iso - a) / (b - a)).clamp(0., 1.);
                        vertices[edge] = std::array::from_fn(|k| {
                            let from = CORNERS[i][k] as f32;
                            let to = CORNERS[j][k] as f32;
                            (pos[k] as f32 + lengths[k] as f32 * (from + (to - from) * t))
                                * self.spacing[k]
                        });
                    }
                    for tri in TRI_TABLE[mask].as_chunks::<3>().0 {
                        if tri[0] < 0 {
                            break;
                        }
                        let [a, b, d] = [tri[0], tri[2], tri[1]].map(|e| vertices[e as usize]);
                        let edge = |p: V3| std::array::from_fn(|i| p[i] - a[i]);
                        let n = cross(edge(b), edge(d));
                        let len = dot(n, n).sqrt();
                        if len < 1e-8 {
                            continue;
                        }
                        if faces.len() >= if c.smooth > 0 { 500_000 } else { 2_000_000 } {
                            return Err("mesh_limit".into());
                        }
                        faces.push([a, b, d]);
                    }
                }
            }
        }
        if faces.is_empty() {
            return Err("no_surface".into());
        }
        Ok(mesh::Mesh::new(c, faces))
    }
}
