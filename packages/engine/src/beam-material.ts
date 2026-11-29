import { AdditiveBlending, Color, MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import { Fn, abs, attribute, exp, float, max, mix, select, sign, sqrt, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';

/** erf(x) ≈ sign(x)·sqrt(1 − exp(−x²(4/π + a x²)/(1 + a x²))), a = 0.147 (Winitzki). */
const erf = (x: Node<'float'>): Node<'float'> => {
  const x2 = x.mul(x);
  const a = float(0.147);
  const num = x2.mul(float(4 / Math.PI).add(a.mul(x2)));
  return sign(x).mul(sqrt(float(1).sub(exp(num.div(float(1).add(a.mul(x2))).negate()))));
};

const makeUniforms = () => ({
  color: uniform(new Color(0x39ff88)),
  intensity: uniform(1),
  sigma: uniform(0.004),
});

export type BeamUniforms = ReturnType<typeof makeUniforms>;

/**
 * Gaussian-beam segment material, after woscope (MIT; shader math public domain).
 * Each instance is one sample-to-sample segment drawn as a quad padded by 4σ. The fragment
 * integrates a Gaussian spot moving at constant speed along the segment, so brightness per
 * segment is constant energy spread over its length: fast jumps are dim, dwell is bright.
 */
export function createBeamMaterial(): { material: MeshBasicNodeMaterial; uniforms: BeamUniforms } {
  const uniforms = makeUniforms();
  const material = new MeshBasicNodeMaterial();
  material.transparent = true;
  material.depthTest = false;
  material.depthWrite = false;
  material.blending = AdditiveBlending;

  const corner = attribute<'vec3'>('position', 'vec3'); // x: 0|1 along, y: -1|1 across
  const a = attribute<'vec2'>('segStart', 'vec2');
  const b = attribute<'vec2'>('segEnd', 'vec2');
  const z = attribute<'float'>('segZ', 'float');

  const delta = b.sub(a);
  const len = delta.length();
  const dir = select(len.greaterThan(1e-6), delta.div(max(len, 1e-6)), vec2(1, 0));
  const nrm = vec2(dir.y.negate(), dir.x);
  const pad = uniforms.sigma.mul(4);
  const along = corner.x.mul(len).add(corner.x.mul(2).sub(1).mul(pad)); // -pad .. len+pad
  const across = corner.y.mul(pad);
  const pos = a.add(dir.mul(along)).add(nrm.mul(across));
  material.positionNode = vec3(pos.x, pos.y, 0);

  const vAlong = varying(along);
  const vAcross = varying(across);
  const vLen = varying(len);
  const vZ = varying(z);

  material.colorNode = Fn(() => {
    const s = uniforms.sigma;
    const k = float(1 / Math.SQRT2).div(s);
    const gaussAcross = exp(vAcross.mul(vAcross).div(s.mul(s).mul(2)).negate());
    const swept = erf(vAlong.mul(k)).sub(erf(vAlong.sub(vLen).mul(k))).div(vLen.mul(2));
    // Zero-length segment limit: a stationary 2D Gaussian (same normalisation per unit time).
    const spot = exp(vAlong.mul(vAlong).div(s.mul(s).mul(2)).negate()).mul(float(1 / Math.sqrt(2 * Math.PI)).div(s));
    const alongTerm = select(vLen.greaterThan(s.mul(0.05)), swept, spot);
    const energy = abs(alongTerm).mul(gaussAcross).mul(s).mul(uniforms.intensity).mul(vZ);
    return vec4(uniforms.color.mul(energy), mix(float(0), float(1), energy.clamp(0, 1)));
  })();

  return { material, uniforms };
}
