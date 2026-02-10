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

// Accumulated cumulative ID-length (or weight) per strategy. We store a single
// running total for each strategy (user requested no rolling history).
let maxHistory = {
  Dewey: 0,
  BinaryExp: 0,
  Token: 0
};
// Short history of sampled cumulative totals so we can draw a time-series line.
const HISTORY_MAX = 500;
let weightHistory = {
  Dewey: [],
  BinaryExp: [],
  Token: []
};

class Node {
  constructor(id, parent, indexInParent = 0) {
    this.id = id;
    this.parent = parent;
    this.depth = parent ? parent.depth + 1 : 0;
    this.pathID = parent ? [...parent.pathID, indexInParent] : [0];
    this.weight = strategy.getWeight(this.id);

    // Track IDs for multiple strategies simultaneously so we can compare
    // distributions regardless of the active `strategy` used to grow the
    // tree. We generate IDs for Dewey, BinaryExp, and Token strategies.
    this.ids = {};
    if (!parent) {
      // root IDs for each strategy (match resetTree choices)
      this.ids.Dewey = [0];
      this.ids.BinaryExp = 0n;
      this.ids.Token = [{ t: 0, h: 0 }];
    } else {
      // Use the same insertion index (indexInParent) for all strategies.
      // Pass the parent Node object to the strategy.generateID calls so the
      // strategy implementations can access `parent.id` as they expect.
      this.ids.Dewey = new DeweyStrategy().generateID(parent, indexInParent);
      this.ids.BinaryExp = new BinaryExpStrategy().generateID(parent, indexInParent);
      this.ids.Token = new TokenStrategy().generateID(parent, indexInParent);
    }

      // Record per-strategy weight into rolling series for time-series plots.
      try {
        const wd = new DeweyStrategy().getWeight(this.ids.Dewey);
        const wb = new BinaryExpStrategy().getWeight(this.ids.BinaryExp);
        const wt = new TokenStrategy().getWeight(this.ids.Token);

        // Accumulate into the running totals (single number per strategy).
        weightSeries.Dewey += Number(wd) || 0;
        weightSeries.BinaryExp += Number(wb) || 0;
        weightSeries.Token += Number(wt) || 0;
      } catch (e) {
        // ignore if strategies fail
      }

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
    let max_weight = 15; // for color mapping
    if (isEncoded) {
      max_weight = 40;
    }
    let weightNorm = map(this.weight, 1, max_weight, 0, 1);
    let startColor = color(200, 220, 240),
      midColor = color(255, 180, 50),
      endColor = color(220, 50, 50);

    let nodeColor =
      weightNorm < 0.5
        ? lerpColor(startColor, midColor, weightNorm * 2)
        : lerpColor(midColor, endColor, (weightNorm - 0.5) * 2);

    let dR = nodeRadiusBase + weightNorm * 40;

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

  // Draw weight distributions for selected strategies across all nodes.
  drawWeightDistributions();
}

// Draw simple histograms of ID weights for a few strategies at the bottom
// of the canvas. Uses linear bins (20) between min and max weight per
// strategy and draws small labeled histograms side-by-side.

let lastN = 0;

/**
 * Renders the weight distribution visualization for node strategies.
 * Refactored for modularity and readability.
 */
function drawWeightDistributions() {
  if (!nodes?.length) return;

  // 1. Setup Layout Constants
  const margin = 12;
  const totalH = 100; 
  const yStart = height - (totalH + margin);
  
  // 2. Define the "Safe Zone" (The White Plotting Box)
  const graphBox = {
    x: margin + 6,
    y: yStart + 24, // Leaves 24px at top for legend
    w: width - (margin * 2) - 12,
    h: totalH - 36,  // Leaves room at top and bottom
    get right() { return this.x + this.w; },
    get bottom() { return this.y + this.h; }
  };

  const STRATEGIES = [
    { name: 'Dewey',     color: color(30, 120, 200),  instance: new DeweyStrategy() },
    { name: 'BinaryExp',  color: color(200, 80, 30),  instance: new BinaryExpStrategy() },
    { name: 'Token',      color: color(80, 180, 90),  instance: new TokenStrategy() }
  ];

  updateWeightHistory(STRATEGIES);
  const globalMax = Math.max(1, ...STRATEGIES.map(s => maxHistory[s.name] || 0));

  push();
  
  // --- A. BACKGROUND ---
  noStroke();
  fill(240, 240, 240, 200);
  rect(0, yStart - 6, width, totalH + 12);

  // --- B. THE WHITE PLOT BOX ---
  fill(250);
  stroke(220);
  rect(graphBox.x, graphBox.y, graphBox.w, graphBox.h);

  // --- C. GRID & LINES ---
  drawGridLines(graphBox, globalMax);
  drawHistoryLines(STRATEGIES, graphBox, globalMax);

  // --- D. LEGEND (Top Left of container) ---
  drawLegend(STRATEGIES, margin + 10, yStart + 8);

  // --- E. NODE COUNT (Top Right of container) ---
  fill(40);
  noStroke();
  textSize(12);
  textAlign(RIGHT, CENTER);
  text(`nodes: ${nodes.length}`, width - margin - 10, yStart + 8);

  pop();
}

/**
 * Legend now takes specific x, y coordinates
 */
function drawLegend(strategies, x, y) {
  const spacing = 100;
  strategies.forEach((strat, i) => {
    const lx = x + (i * spacing);
    
    // Icon
    fill(strat.color);
    noStroke();
    rect(lx, y - 5, 10, 10);
    
    // Text
    fill(40);
    textAlign(LEFT, CENTER);
    textSize(11);
    let strat_name = strat.name;
    if (strat_name === 'BinaryExp') {
      strat_name = 'Binary';
    }
    text(strat_name, lx + 14, y);
  });
}
/**
 * Grid lines now use the exact bounds of graphBox
 */
/**
 * Draws dynamic grid lines using "Pretty Numbers" logic.
 * Scaled strictly to the graphBox bounds.
 */
function drawGridLines(box, globalMax) {
  // 1. Calculate a "pretty" step size (multiples of 1, 2, 5, or 10)
  const targetDivisions = 4;
  const rawStep = globalMax / targetDivisions;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep || 1)));
  const normalizedStep = rawStep / magnitude;

  let cleanStep;
  if (normalizedStep < 1.5) cleanStep = 1;
  else if (normalizedStep < 3) cleanStep = 2;
  else if (normalizedStep < 7) cleanStep = 5;
  else cleanStep = 10;

  const step = cleanStep * magnitude;

  // 2. Render lines
  stroke(220);
  strokeWeight(1);
  
  // We loop by the 'step' value to ensure labels land on clean integers
  for (let val = 0; val <= globalMax; val += step) {
    // Map the value to the box coordinates
    const py = box.bottom - (val / globalMax) * box.h;
    
    // Safety: don't draw if the math pushes it slightly outside the box
    if (py < box.y - 1 || py > box.bottom + 1) continue;

    line(box.x, py, box.right, py);
    
    push();
    noStroke();
    fill(120);
    textSize(9);
    textAlign(LEFT, BOTTOM);
    text(Math.round(val), box.x + 4, py - 2);
    pop();
    
    stroke(220); // Reset stroke for next line
  }
}

/**
 * History lines now use the exact same box bounds
 */
function drawHistoryLines(strategies, box, globalMax) {
  strategies.forEach(strat => {
    const history = weightHistory[strat.name];
    if (!history || history.length < 2) return;

    stroke(strat.color);
    strokeWeight(2);
    noFill();
    
    beginShape();
    history.forEach((val, i) => {
      // X maps to box width, Y maps to box height
      const px = box.x + (i / (history.length - 1)) * box.w;
      const py = box.bottom - (val / globalMax) * box.h;
      
      // Safety: Constrain py so it never leaves the box
      const constrainedY = constrain(py, box.y, box.bottom);
      vertex(px, constrainedY);
    });
    endShape();
  });
}

/**
 * Updates the historical weight data for each strategy
 */
function updateWeightHistory(strategies) {
  for (let i = lastN; i < nodes.length; i++) {
    const node = nodes[i];
    
    strategies.forEach(strat => {
      const weight = strat.instance.getWeight(node.ids[strat.name]);
      maxHistory[strat.name] = max(maxHistory[strat.name] || 0, weight);
      weightHistory[strat.name].push(maxHistory[strat.name]);
    });
  }
  lastN = nodes.length;
}

function drawBackground(p, ui) {
  noStroke();
  fill(240, 240, 240, 200);
  rect(0, ui.y0 - ui.padding, width, ui.totalHeight + (ui.padding * 2));
  
  fill(250);
  rect(p.x + ui.padding, p.y + ui.padding, p.innerW, p.h - (ui.padding * 2));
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

  // Reset cumulative totals so plots start fresh on tree reset.
  maxHistory = {
    Dewey: 0,
    BinaryExp: 0,
    Token: 0
  };
  // Reset sampled history as well
  weightHistory = {
    Dewey: [],
    BinaryExp: [],
    Token: []
  };
  lastN = 0;

  if (isLowRes) {
    createLoop({ duration: 1200.0 / 30.0, gif: true })
  }
}
