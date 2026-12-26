// One resource scope per WebGL canvas. Register each allocation before the next
// GL call, so a failed shader or framebuffer follows the normal teardown path.
export function resources(gl: WebGL2RenderingContext) {
  const releases: (() => void)[] = [];
  let disposed = false;
  function own<T>(handle: T | null, remove: (value: T) => void): T {
    if (!handle) throw Error("webgl");
    releases.push(() => remove(handle));
    return handle;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    gl.useProgram(null);
    for (const release of releases.reverse()) release();
    releases.length = 0;
  }
  return {
    own,
    dispose,
    get disposed() {
      return disposed;
    },
  };
}
