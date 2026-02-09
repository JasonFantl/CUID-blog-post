/**
 * --- DISPLAY CODE ---
 * Force-directed rendering only (all tidy-tree code removed).
 *
 * Requested behavior:
 * - Global desiredDis.
 * - Each node gets a per-node random factor r in [0.8, 1].
 * - Rest length from parent uses subtree sizes.
 * - Each child has an extra "push away from screen center" bias (constant).
 * - center_display camera lerps toward center-of-mass (uniform weights).
 * - NEW: auto-zoom to fit all nodes (plus margin), smoothly.
 */

// ---- Global knobs ----
let desiredDis = 10;          // base desired edge length
let centerPush = 0.6;         // outward bias strength (velocity units per frame)
let centerPushMax = 3.0;      // cap outward bias
let centerPushDeadzone = 20;  // px; don't push if near exact center

// Camera / display center
let center_display = { x: 0, y: 0 };
let center_display_lerp = 0.08; // 0..1, smaller = smoother / slower

// Auto-zoom
let zoom_display = 0.4;          // current zoom
let zoom_display_lerp = 0.08;    // 0..1
let zoom_margin_px = 40;        // extra screen margin (in pixels)
let zoom_min = 0.05;
let zoom_max = 2.5;

class Node {
  constructor(id, parent, indexInParent = 0) {
    this.id = id;
    this.parent = parent;
    this.depth = parent ? parent.depth + 1 : 0;
    this.pathID = parent ? [...parent.pathID, indexInParent] : [0];
    this.weight = strategy.getWeight(this.id);

    this.subtreeSize = 1; // counts self + all descendants

    // Per-node random factor in [0.8, 1.0]
    this.rand = random(0.8, 1.0);

    this.children = [];

    if (parent) {
      parent.children.push(this);
      for (let cur = parent; cur; cur = cur.parent) cur.subtreeSize += 1;
    }

    // force init
    let initX, initY;
    if (parent) {
      const angle = random(0, TWO_PI);
      const d = this.desiredLen || desiredDis;
      initX = parent.force.x + cos(angle) * d;
      initY = parent.force.y + sin(angle) * d;
    } else {
      initX = width / 2;
      initY = height / 2;
    }

    this.force = { x: initX, y: initY, vx: 0, vy: 0 };
  }

  display() { this.displayNode(); }

  displayConnection() {
    if (!this.parent) return;
    stroke(40, 40, 40, 220);
    strokeWeight(sqrt(this.subtreeSize) + 1);
    line(this.parent.force.x, this.parent.force.y, this.force.x, this.force.y);
  }

  displayNode() {
    let weightNorm = map(this.weight, 1, 15, 0, 1);
    let startColor = color(200, 220, 240),
      midColor = color(255, 180, 50),
      endColor = color(220, 50, 50);

    let nodeColor =
      weightNorm < 0.5
        ? lerpColor(startColor, midColor, weightNorm * 2)
        : lerpColor(midColor, endColor, (weightNorm - 0.5) * 2);

    let dR = nodeRadiusBase + this.weight * 2.5;

    if (this.parent == null) {
      stroke(20);
      strokeWeight(1.5);
      fill(0,0,0,0);
      ellipse(this.force.x, this.force.y, dR*2, dR*2);
    }

    stroke(20);
    strokeWeight(1.5);
    fill(nodeColor);
    ellipse(this.force.x, this.force.y, dR, dR);
  }
}

function displayUI() {
  noStroke();
  textAlign(LEFT, TOP);

  let controls = [
    "['L'] Weight: " + (isEncoded ? "Elias Omega" : "Simplified"),
    "[Space] " + (isPaused ? "RESUME" : "PAUSE"),
    "desiredDis: " + desiredDis.toFixed(0),
    "centerPush: " + centerPush.toFixed(2),
    "zoom: " + zoom_display.toFixed(2)
  ];

  fill(100);
  for (let i = 0; i < controls.length; i++) {
    text(controls[i], 25, 50 + i * 20);
  }
}

// Update camera center_display to track center-of-mass (uniform weights).
function updateCenterDisplay() {
  if (!nodes || nodes.length === 0) {
    center_display.x = width / 2;
    center_display.y = height / 2;
    return;
  }

  let sx = 0, sy = 0;
  for (let i = 0; i < nodes.length; i++) {
    sx += nodes[i].force.x;
    sy += nodes[i].force.y;
  }
  const comX = sx / nodes.length;
  const comY = sy / nodes.length;

  if (!isFinite(center_display.x) || !isFinite(center_display.y) || (center_display.x === 0 && center_display.y === 0)) {
    center_display.x = comX;
    center_display.y = comY;
    return;
  }

  center_display.x = lerp(center_display.x, comX, center_display_lerp);
  center_display.y = lerp(center_display.y, comY, center_display_lerp);
}

// Compute bounding box of all nodes in world coords, including node radius padding.
function computeWorldBounds() {
  if (!nodes || nodes.length === 0) {
    return { minX: width / 2, maxX: width / 2, minY: height / 2, maxY: height / 2 };
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const x = n.force.x;
    const y = n.force.y;

    // approximate drawn radius padding
    const r = (nodeRadiusBase + n.weight * 2.5) * 0.5 + 4;

    if (x - r < minX) minX = x - r;
    if (y - r < minY) minY = y - r;
    if (x + r > maxX) maxX = x + r;
    if (y + r > maxY) maxY = y + r;
  }

  return { minX, maxX, minY, maxY };
}

// Update zoom_display so the full bounds fit on screen (plus margin), smoothly.
function updateZoomDisplay() {
  if (!nodes || nodes.length === 0) return;

  let minX = Infinity, minY = Infinity;
  let maxX = -Infinity, maxY = -Infinity;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const x = n.force.x;
    const y = n.force.y;

    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  const worldW = Math.max(1e-6, maxX - minX);
  const worldH = Math.max(1e-6, maxY - minY);

  const availW = Math.max(1, width  - 2 * zoom_margin_px);
  const availH = Math.max(1, height - 2 * zoom_margin_px);

  const targetZoom = constrain(
    Math.min(availW / worldW, availH / worldH),
    zoom_min,
    zoom_max
  );

  zoom_display = lerp(zoom_display, targetZoom, zoom_display_lerp);
}


// Render and update the entire tree (force-directed only).
function renderTree() {
  push();

  // Physics in world coordinates; camera affects drawing only.
  if (!isPaused) applyForceDirectedPhysics();

  updateCenterDisplay();
  updateZoomDisplay();

  // Camera transform: draw so that center_display appears at screen center.
  translate(width / 2, height / 2);
  scale(zoom_display);
  translate(-center_display.x, -center_display.y);

  for (let n of nodes) n.displayConnection();
  for (let n of nodes) n.display();

  pop();
}

// --- Spatial-hash helpers (module/global scope) ---
let _grid = new Map(); // Map<int, headIndex>
let _next = null;      // Int32Array linked-list "next" per node

function _hashCell(cx, cy) {
  return ((cx * 73856093) ^ (cy * 19349663)) | 0;
}

let velDamp = 0.92;
let orbitDamp = 0.55;
let orbitDampRadius = 40;

function applyForceDirectedPhysics() {
  const n = nodes.length;
  if (n === 0) return;

  const springK = 0.09;
  const friction = 0.66;

  const repelRadius = 220;
  const repelRadius2 = repelRadius * repelRadius;
  const cellSize = repelRadius;
  const invCell = 1 / cellSize;

  const repulsion = 2200;
  const minSeparation = 6;
  const minD2 = minSeparation * minSeparation;

  const maxVelocity = 10;
  const maxSpring = 120;

  if (!_next || _next.length < n) _next = new Int32Array(n);

  _grid.clear();
  for (let i = 0; i < n; i++) {
    const a = nodes[i].force;
    const cx = Math.floor(a.x * invCell);
    const cy = Math.floor(a.y * invCell);
    const key = _hashCell(cx, cy);

    const head = _grid.get(key);
    _next[i] = (head === undefined) ? -1 : head;
    _grid.set(key, i);
  }

  for (let i = 0; i < n; i++) {
    const ai = nodes[i].force;
    const acx = Math.floor(ai.x * invCell);
    const acy = Math.floor(ai.y * invCell);

    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const key = _hashCell(acx + ox, acy + oy);
        let j = _grid.get(key);
        if (j === undefined) continue;

        while (j !== -1) {
          if (j > i) {
            const bj = nodes[j].force;
            let dx = ai.x - bj.x;
            let dy = ai.y - bj.y;
            let d2 = dx * dx + dy * dy;

            if (d2 <= repelRadius2) {
              if (d2 < minD2) d2 = minD2;

              const f = repulsion / d2;
              const invD = 1 / Math.sqrt(d2);
              const fx = dx * invD * f;
              const fy = dy * invD * f;

              ai.vx += fx; ai.vy += fy;
              bj.vx -= fx; bj.vy -= fy;
            }
          }
          j = _next[j];
        }
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const a = nodes[i].force;
    a.vx = constrain(a.vx, -maxVelocity, maxVelocity);
    a.vy = constrain(a.vy, -maxVelocity, maxVelocity);
  }

  const cx0 = width / 2;
  const cy0 = height / 2;
  for (let i = 0; i < n; i++) {
    const a = nodes[i].force;
    let dx = a.x - cx0;
    let dy = a.y - cy0;
    const d2 = dx * dx + dy * dy;

    if (d2 > centerPushDeadzone * centerPushDeadzone) {
      const d = Math.sqrt(d2);
      const invD = 1 / d;
      let push = centerPush;
      if (push > centerPushMax) push = centerPushMax;

      a.vx += dx * invD * push;
      a.vy += dy * invD * push;

      a.vx = constrain(a.vx, -maxVelocity, maxVelocity);
      a.vy = constrain(a.vy, -maxVelocity, maxVelocity);
    }
  }

  for (let i = 0; i < n; i++) {
    const a = nodes[i].force;
    a.vx *= velDamp;
    a.vy *= velDamp;
  }

  for (let i = 0; i < n; i++) {
    const a = nodes[i].force;

    const rx = a.x - cx0;
    const ry = a.y - cy0;
    const r2 = rx * rx + ry * ry;
    if (r2 <= orbitDampRadius * orbitDampRadius) continue;

    const r = Math.sqrt(r2);
    const invR = 1 / r;

    const ux = rx * invR;
    const uy = ry * invR;

    const tx = -uy;
    const ty = ux;

    const vt = a.vx * tx + a.vy * ty;

    a.vx -= tx * vt * orbitDamp;
    a.vy -= ty * vt * orbitDamp;
  }

  for (let i = 0; i < n; i++) {
    const node = nodes[i];
    const a = node.force;

    if (!node.parent) {
      a.x = width / 2;
      a.y = height / 2;
      a.vx = 0; a.vy = 0;
      continue;
    }

    const p = node.parent.force;
    let dx = p.x - a.x;
    let dy = p.y - a.y;
    const dist2 = dx * dx + dy * dy;
    const dist = Math.sqrt(dist2);

    const parentSub = node.parent.subtreeSize;
    const mySub = node.subtreeSize;

    const restLen = (desiredDis + 10 * Math.sqrt(parentSub) + 20 * Math.sqrt(mySub)) * node.rand;

    let f = (dist - restLen) * springK;
    f = constrain(f, -maxSpring, maxSpring);

    const invD = dist > 1e-9 ? 1 / dist : 0;
    a.vx += dx * invD * f;
    a.vy += dy * invD * f;

    a.vx = constrain(a.vx, -maxVelocity, maxVelocity);
    a.vy = constrain(a.vy, -maxVelocity, maxVelocity);

    a.x += a.vx;
    a.y += a.vy;

    a.vx *= friction;
    a.vy *= friction;
  }
}

function resetTree() {
  let startID;
  if (strategy instanceof TokenStrategy) startID = [{ t: 0, h: 0 }];
  else if (strategy instanceof DeweyStrategy) startID = [0];
  else if (strategy instanceof BinaryExpStrategy) startID = 0n;
  else startID = "0";

  nodes = [new Node(startID, null, 0)];

  center_display.x = width / 2;
  center_display.y = height / 2;
  zoom_display = 0.4;

  if (isLowRes) {
    createLoop({ duration: 1200.0 / 30.0, gif: true })
  }
}
