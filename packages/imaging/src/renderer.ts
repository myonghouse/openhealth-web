import { resources } from "./resources.js";
import type { Triple } from "./types.js";
export type Part = {
  name: string;
  node: number;
  material: string;
  layer: number;
  center: Triple;
  min: Triple;
  max: Triple;
  size: number;
  first: number;
  count: number;
};
export type View = {
  opacity: number[];
  selected: number;
  solo: boolean;
  hidden: number[];
  yaw: number;
  pitch: number;
  zoom: number;
  center: Triple;
  cut: number;
  activation: number;
  pan: [number, number];
};
export const palette = [
  "#f5e0bd",
  "#c45946",
  "#5cbfbd",
  "#e3c9a9",
  "#8a95a6",
  "#dfccaa",
];
export const initial: View = {
  opacity: [100, 100, 100, 100, 0, 0],
  selected: -1,
  solo: false,
  hidden: [],
  yaw: 0,
  pitch: 0,
  zoom: 1,
  center: [0, 0.85, 0],
  cut: 100,
  activation: 0,
  pan: [0, 0],
};
const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in uint id;
uniform vec4 camera;
uniform vec3 center;
uniform vec2 pan;
uniform sampler2D palette;
uniform bool picking;
out vec3 norm;
out float height;
flat out vec4 color;
void main(){
 vec4 tint=texelFetch(palette,ivec2(int(id)%256,int(id)/256),0);
 float a=camera.x,b=camera.y;
 mat3 view=mat3(1.,0.,0.,0.,cos(b),sin(b),0.,-sin(b),cos(b))*mat3(cos(a),0.,-sin(a),0.,1.,0.,sin(a),0.,cos(a));
 vec3 p=view*(position-center);
 height=position.y;
 gl_Position=vec4(p.xy*camera.zw+pan,-p.z*.3,1.);
 norm=view*normal;
 color=picking?vec4(float((id+1u)%256u)/255.,float((id+1u)/256u)/255.,0.,1.):tint;
}`;
const fragment = `#version 300 es
precision highp float;
in vec3 norm;
in float height;
flat in vec4 color;
uniform bool picking;
uniform float cut;
out vec4 pixel;
void main(){
 if(height>cut)discard;
 if(picking){pixel=color;return;}
 vec3 n=normalize(norm);
 float light=.32+.64*max(0.,dot(n,normalize(vec3(-.45,.7,1.))))+.19*max(0.,dot(n,normalize(vec3(.7,-.1,.4))));
 vec3 shine=vec3(.17)*pow(max(0.,dot(n,normalize(vec3(-.24,.34,1.)))),22.);
 pixel=vec4(color.rgb*light+shine,color.a);
}`;
export function renderer(canvas: HTMLCanvasElement, data: Uint8Array) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  })!;
  if (!gl) throw Error("webgl");
  const len = new DataView(data.buffer, data.byteOffset).getUint32(0, true);
  const { parts, vertices }: { parts: Part[]; vertices: number } = JSON.parse(
    new TextDecoder().decode(data.subarray(4, len + 4)),
  );
  const start = (len + 7) & ~3;
  const scope = resources(gl);
  const { own, dispose } = scope;
  try {
    const program = own(gl.createProgram(), (v) => gl.deleteProgram(v));
    for (const [kind, src] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const s = gl.createShader(kind);
      if (!s) throw Error("shader");
      try {
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
          throw Error(gl.getShaderInfoLog(s) ?? "Shader");
        gl.attachShader(program, s);
      } finally {
        gl.deleteShader(s);
      }
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error("shader");
    gl.useProgram(program);
    const vao = own(gl.createVertexArray(), (v) => gl.deleteVertexArray(v));
    gl.bindVertexArray(vao);
    const vbo = own(gl.createBuffer(), (v) => gl.deleteBuffer(v)),
      ibo = own(gl.createBuffer(), (v) => gl.deleteBuffer(v)),
      tex = own(gl.createTexture(), (v) => gl.deleteTexture(v));
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      data.subarray(start, start + vertices),
      gl.STATIC_DRAW,
    );
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.vertexAttribPointer(1, 3, gl.BYTE, true, 20, 12);
    gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_INT, 20, 16);
    for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      data.subarray(start + vertices),
      gl.STATIC_DRAW,
    );
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.DITHER);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, 16);
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const camera = uniform("camera"),
      center = uniform("center"),
      pan = uniform("pan"),
      picking = uniform("picking"),
      cut = uniform("cut");
    // Picking must never write IDs into the displayed, multisampled color buffer.
    const target = own(gl.createFramebuffer(), (v) => gl.deleteFramebuffer(v));
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    const attachment = (format: number, slot: number) => {
      const buffer = own(gl.createRenderbuffer(), (v) =>
        gl.deleteRenderbuffer(v),
      );
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorage(gl.RENDERBUFFER, format, 1, 1);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, buffer);
    };
    attachment(gl.RGBA8, gl.COLOR_ATTACHMENT0);
    attachment(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw Error("picking");
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const rgba = new Uint8Array(256 * 16 * 4);
    const colors = palette.map((c) => parseInt(c.slice(1), 16));
    let cached: View | undefined;
    const opaque: { first: number; count: number }[] = [];
    const transparent: { part: Part; depth: number }[] = [];
    let lastYaw = NaN,
      lastPitch = NaN;
    function update(view: View) {
      if (
        cached &&
        cached.opacity === view.opacity &&
        cached.hidden === view.hidden &&
        cached.solo === view.solo &&
        cached.selected === view.selected &&
        cached.activation === view.activation
      )
        return;
      const hidden = new Set(view.hidden);
      opaque.length = transparent.length = 0;
      lastYaw = NaN;
      for (const [i, part] of parts.entries()) {
        const selected = part.node === view.selected;
        const opacity = view.opacity[part.layer];
        if (!opacity || (view.solo && !selected) || hidden.has(part.node))
          continue;
        const rgb = selected ? 0x59ead1 : colors[part.layer];
        const a = part.layer === 1 && selected ? view.activation / 100 : 0;
        rgba[4 * i] = (rgb >> 16) * (1 - a) + 255 * a;
        rgba[4 * i + 1] = ((rgb >> 8) & 255) * (1 - a) + 117 * a;
        rgba[4 * i + 2] = (rgb & 255) * (1 - a) + 24 * a;
        rgba[4 * i + 3] = Math.round(opacity * 2.55);
        if (opacity < 100) {
          transparent.push({ part, depth: 0 });
          continue;
        }
        const last = opaque.at(-1);
        if (last && last.first + last.count === part.first)
          last.count += part.count;
        else opaque.push({ first: part.first, count: part.count });
      }
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        256,
        16,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        rgba,
      );
      cached = view;
    }
    function draw(view: View, pick?: number[]) {
      const { width: w, height: h } = canvas;
      if (
        scope.disposed ||
        !w ||
        !h ||
        gl.isContextLost() ||
        pick?.some((v) => !(v >= 0 && v < 1))
      )
        return -1;
      update(view);
      if (pick) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.viewport(
          -Math.floor(pick[0] * w),
          Math.floor(pick[1] * h) + 1 - h,
          w,
          h,
        );
      } else gl.viewport(0, 0, w, h);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const z = Math.min(1.05, (w / h) * 2.05) * view.zoom;
      const yaw = (view.yaw * Math.PI) / 180,
        pitch = (view.pitch * Math.PI) / 180;
      gl.uniform4f(camera, yaw, pitch, (z * h) / w, z);
      gl.uniform3fv(center, view.center);
      gl.uniform2fv(pan, view.pan);
      gl.uniform1i(picking, pick ? 1 : 0);
      const cutHeight = view.cut * 0.018;
      gl.uniform1f(cut, cutHeight);
      for (const r of opaque)
        gl.drawElements(gl.TRIANGLES, r.count, gl.UNSIGNED_INT, r.first * 4);
      if (transparent.length) {
        // Draw translucent front faces far-to-near in current camera space.
        if (lastYaw !== yaw || lastPitch !== pitch) {
          const nx = -Math.cos(pitch) * Math.sin(yaw),
            ny = Math.sin(pitch),
            nz = Math.cos(pitch) * Math.cos(yaw);
          for (const entry of transparent) {
            const [x, y, z] = entry.part.center;
            entry.depth = nx * x + ny * y + nz * z;
          }
          transparent.sort(
            (a, b) => a.depth - b.depth || a.part.first - b.part.first,
          );
          lastYaw = yaw;
          lastPitch = pitch;
        }
        if (!pick) {
          gl.enable(gl.BLEND);
          gl.blendFuncSeparate(
            gl.SRC_ALPHA,
            gl.ONE_MINUS_SRC_ALPHA,
            gl.ONE,
            gl.ONE_MINUS_SRC_ALPHA,
          );
          gl.depthMask(false);
        }
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
        for (const { part } of transparent) {
          if (part.min[1] > cutHeight) continue;
          // Only a part intersecting the cut can expose its normally hidden back faces.
          const section = view.cut < 100 && part.max[1] > cutHeight;
          if (section && pick) gl.disable(gl.CULL_FACE);
          if (section && !pick) {
            gl.cullFace(gl.FRONT);
            gl.drawElements(
              gl.TRIANGLES,
              part.count,
              gl.UNSIGNED_INT,
              part.first * 4,
            );
            gl.cullFace(gl.BACK);
          }
          gl.drawElements(
            gl.TRIANGLES,
            part.count,
            gl.UNSIGNED_INT,
            part.first * 4,
          );
          if (section && pick) gl.enable(gl.CULL_FACE);
        }
        gl.disable(gl.CULL_FACE);
        gl.depthMask(true);
      }
      if (!pick) return -1;
      const px = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      return parts[px[0] + 256 * px[1] - 1]?.node ?? -1;
    }
    return {
      parts,
      draw,
      dispose,
    };
  } catch (reason) {
    dispose();
    throw reason;
  }
}
