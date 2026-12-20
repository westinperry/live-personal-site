import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh,
  MeshStandardMaterial, Object3D, SphereGeometry, Shape, ExtrudeGeometry
} from 'three';

// Cross-sections run from the bottom to the top. The sides of the brim roll
// upward, while the front and back dip and the crown pinches along the middle.
type Ring = [radius: number, height: number, curl?: number, crease?: number];

function felt(parent: Group, color: number, profile: Ring[]) {
  const sides = 40;
  const vertices: number[] = [];
  const faces: number[] = [];
  profile.forEach(([radius, height, curl = 0, crease = 0], row) => {
    for (let i = 0; i < sides; i++) {
      const angle = i * 2 * Math.PI / sides;
      const x = Math.sin(angle);
      const z = Math.cos(angle);
      const y = height + curl * x ** 4 - crease * (1 - x * x) ** 3;
      vertices.push(radius * x, y, radius * z * 0.96);
      if (!row) continue;
      const a = (row - 1) * sides + i;
      const b = (row - 1) * sides + (i + 1) % sides;
      faces.push(a, b, a + sides, b, b + sides, a + sides);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  parent.add(new Mesh(geometry, new MeshStandardMaterial({ color, side: DoubleSide, roughness: 1 })));
}

function stetson() {
  const hat = new Group();
  hat.name = 'CowboyHat';
  hat.position.set(0, 0.683, -0.012);
  hat.rotation.x = -0.08;
  felt(hat, 0xb67539, [
    [0.37, 0], [0.61, -0.025, 0.025], [0.76, -0.06, 0.14], [0.84, -0.067, 0.25],
    [0.85, -0.045, 0.262], [0.83, -0.022, 0.25], [0.73, -0.018, 0.125],
    [0.6, 0.02, 0.025], [0.48, 0.043]
  ]);
  felt(hat, 0xcb8a46, [
    [0.518, 0.01], [0.485, 0.22], [0.429, 0.425, 0, 0.052],
    [0.37, 0.465, 0, 0.08], [0.24, 0.438, 0, 0.09], [0.1, 0.35, 0, 0.03], [0, 0.313]
  ]);
  felt(hat, 0x532c1c, [[0.525, 0.045], [0.506, 0.163]]);
  felt(hat, 0xe3ac58, [[0.509, 0.146], [0.507, 0.162]]);
  const star = new Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.046 : 0.098;
    const angle = (i * Math.PI) / 5;
    const x = r * Math.sin(angle);
    const y = r * Math.cos(angle);
    if (i === 0) star.moveTo(x, y);
    else star.lineTo(x, y);
  }
  star.closePath();
  const pin = new Mesh(
    new ExtrudeGeometry(star, { depth: 0.019, bevelEnabled: false }),
    new MeshStandardMaterial({ color: 0xffcf63 })
  );
  pin.position.set(0, 0.104, 0.492);
  pin.rotation.x = -0.14;
  hat.add(pin);
  return hat;
}

// Rogue uses narrow vertical strips of a shared gradient atlas. Recolor the
// clothing panels only, preserving the head, skeleton and original skin weights.
export function outfit(model: Group, joints: Record<string, Object3D>) {
  const shirt = 0x477a94;
  const leather = 0x773e23;
  const denim = 0x294762;
  const brass = 0xefad42;
  const scarf = 0xc83c24;
  const panels: Record<string, (u: number) => number> = {
    Body: u => u < 0.12 ? shirt : u < 0.3 ? scarf : u < 0.6 ? brass : u > 0.88 ? denim : leather,
    Arm: u => u < 0.12 ? shirt : u < 0.3 ? 0x9ab6bf : leather,
    Leg: u => u > 0.88 ? denim : u < 0.12 ? 0xa36534 : leather
  };
  const cloth = new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: DoubleSide });
  model.traverse(node => {
    if (!(node instanceof Mesh)) return;
    const part = /^Rogue_(Body|Arm|Leg)/.exec(node.name)?.[1];
    if (!part) return;
    const uv = node.geometry.getAttribute('uv');
    const colors = new Float32Array(uv.count * 3);
    const color = new Color();
    for (let i = 0; i < uv.count; i++) {
      color.setHex(panels[part](uv.getX(i))).toArray(colors, i * 3);
    }
    node.geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    node.material = cloth;
  });
  joints.head.add(stetson());
  const buckle = new Mesh(new SphereGeometry(1, 16, 10), new MeshStandardMaterial({ color: brass }));
  buckle.scale.set(0.126, 0.085, 0.033);
  buckle.position.set(0, -0.02, 0.348);
  joints.spine.add(buckle);
}
