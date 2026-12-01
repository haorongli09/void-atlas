import { test, expect } from '@playwright/test';
import { desktopDiskFragment, diskFragment } from '../src/shaders.js';

function renderSamples(source) {
  const gl = document.createElement('canvas').getContext('webgl2', { antialias: false });
  const vertex = `#version 300 es
    void main() { gl_Position = vec4(0., 0., 0., 1.); gl_PointSize = 1.; }`;
  // Supply the two sRGB results observed on the reference GPU, then inspect the
  // shader output itself. The test does not depend on the host's blend precision.
  const fragment = `#version 300 es
    precision highp float;
    precision highp int;
    #define varying in
    #define gl_FragColor pixel
    out vec4 pixel;
    uniform uint inputBits;
  ` + source.replace('varying vec2 vUv;', 'const vec2 vUv = vec2(.625);')
    .replace('#include <tonemapping_fragment>', '')
    .replace('#include <colorspace_fragment>', 'gl_FragColor = vec4(vec3(uintBitsToFloat(inputBits)), 1.);')
    .replace(/}\s*$/, `uint resultBits = floatBitsToUint(gl_FragColor.r);
      pixel = vec4(float(resultBits & 255u),float((resultBits >> 8u) & 255u),float((resultBits >> 16u) & 255u),255.) / 255.;
    }`);
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.viewport(0, 0, 1, 1);
  const inputs = [
    [1, 0x3e9b9fff], [1, 0x3e9ba000], [1, 0x3e9ba001], [1, 0], [0, 0x3e9ba000],
  ];
  return inputs.map(([horizon, bits]) => {
    gl.uniform3f(gl.getUniformLocation(program, 'uWeights'), 1 - horizon, horizon, 0);
    gl.uniform1ui(gl.getUniformLocation(program, 'inputBits'), bits);
    gl.drawArrays(gl.POINTS, 0, 1);
    const pixel = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return pixel[0] | pixel[1] << 8 | pixel[2] << 16;
  });
}

test('the horizon blend boundary follows the desktop and compact artwork', async ({ page }) => {
  await page.goto('/prototype.html');
  for (const [shader, boundary] of [[desktopDiskFragment, 0x9b9fff], [diskFragment, 0x9ba000]]) {
    const samples = await page.evaluate(renderSamples, shader);
    expect(samples).toEqual([0x9b9fff, boundary, 0x9ba001, 0, 0x9ba000]);
  }
});
