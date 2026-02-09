/**
 * --- DISPLAY CODE ---
 * Tidy-tree rendering only (force-directed code removed).
 */

class Node {
  constructor(id, parent, indexInParent = 0) {
    // Minimal persistent topology data
    this.id = id;
    this.parent = parent;
    this.depth = parent ? parent.depth + 1 : 0;
    this.pathID = parent ? [...parent.pathID, indexInParent+1] : [1];
    this.weight = strategy.getWeight(this.id);

    // ---- Tidy layout state only ----
    let initTidyX = 0;
    let initTidyY = 80 + this.depth * verticalSpacing;
    if (this.parent) {
      initTidyX = this.parent.tidy ? this.parent.tidy.x : 0;
    } else {
      initTidyX = width / 2;
      initTidyY = 80;
    }

    this.tidy = {
      x: initTidyX,
      targetX: initTidyX,
      relX: 0,
      vx: 0,
      y: initTidyY
      // vy removed (was unused except set to 0)
    };
  }

  display() {
    this.displayNode();
  }

  displayConnection() {
    if (!this.parent) return;

    let px = this.parent.tidy.x;
    let py = this.parent.tidy.y;
    let cx = this.tidy.x;
    let cy = this.tidy.y;

  // Highlight the edge only when BOTH endpoints are currently highlighted
  const now = Date.now();
  const selfHighlighted = this._highlightUntil && now < this._highlightUntil;
  const parentHighlighted = this.parent && this.parent._highlightUntil && now < this.parent._highlightUntil;
  const highlightEdge = selfHighlighted && parentHighlighted;
  if (highlightEdge) stroke(255, 140, 30, 220);
  else stroke(60, 75, 90, 200);
  strokeWeight(highlightEdge ? 3.0 : 2.0);
    noFill();
    bezier(px, py, px, cy - verticalSpacing * 0.45, cx, cy - verticalSpacing * 0.55, cx, cy);
  }

  displayNode() {
  // Use a neutral (non-weighted) color for nodes by default. If the node
  // is currently highlighted (set by the path-highlighting timer), use an
  // accent fill and a heavier stroke.
  const isHighlighted = this._highlightUntil && Date.now() < this._highlightUntil;
  let dR = 10 + this.pathID.reduce((acc, val) => acc + Number(val), 0) * 7.5;
  let nodeColor = isHighlighted ? color(255, 220, 120) : color(255);
    let label = this.pathID.join(".");
    let cx = this.tidy.x;
    let cy = this.tidy.y;

  stroke(20);
  strokeWeight(isHighlighted ? 3.0 : 1.8);
  fill(nodeColor);
  ellipse(cx, cy, dR, dR);

    let labelY = cy;
    stroke(255);
    strokeWeight(4);
    textAlign(CENTER, CENTER);
    textSize(11);
    textStyle(BOLD);
    // text(label, cx, labelY);
    noStroke();
    fill(20);
    text(label, cx, labelY);
  }
}

function displayUI() {
  noStroke();
  fill(40);
  textAlign(LEFT, TOP);

  let controls = [
    "['L'] Weight: " + (isEncoded ? "Elias Omega" : "Simplified"),
    "[Space] " + (isPaused ? "RESUME" : "PAUSE")
  ];

  fill(100);
  for (let i = 0; i < controls.length; i++) {
    text(controls[i], 25, 50 + i * 20);
  }
}


// ---- Zoom-to-fit (tidy) ----
const fitMargin = 60;          // px padding around tree
const minZoom = 0.15;
const maxZoom = 1.0;

// Root stays fixed on screen here:
const rootScreenAnchor = { x: () => width / 2, y: () => 80 };

// Optional: include node radius so circles/labels don't clip.
function computeMaxVisualRadiusPx() {
  let maxR = 0;
  for (const n of nodes) {
    const r = nodeRadiusBase + n.weight * 2.5; // same as displayNode
    if (r > maxR) maxR = r;
  }
  // extra room for label above the node
  return maxR + 22;
}

// Bounds in coordinates relative to the root (so anchor math is correct).
function computeRelativeBoundsToRoot(root) {
  if (!root || nodes.length === 0) return null;

  let minDx = Infinity, maxDx = -Infinity, minDy = Infinity, maxDy = -Infinity;
  const rx = root.tidy.x;
  const ry = root.tidy.y;

  for (const n of nodes) {
    const dx = n.tidy.x - rx;
    const dy = n.tidy.y - ry;
    if (dx < minDx) minDx = dx;
    if (dx > maxDx) maxDx = dx;
    if (dy < minDy) minDy = dy;
    if (dy > maxDy) maxDy = dy;
  }
  return { minDx, maxDx, minDy, maxDy };
}

function updateZoomToFitAnchoredAtRoot(root) {
  if (!root || nodes.length === 0) return;

  const ax = rootScreenAnchor.x();
  const ay = rootScreenAnchor.y();

  const extra = fitMargin + computeMaxVisualRadiusPx();

  // Asymmetric available space around the anchor.
  const availLeft  = max(1e-6, ax - extra);
  const availRight = max(1e-6, (width  - ax) - extra);
  const availUp    = max(1e-6, ay - extra);
  const availDown  = max(1e-6, (height - ay) - extra);

  const b = computeRelativeBoundsToRoot(root);
  if (!b) return;

  // Required zoom so that:
  // ax + zoom*dx stays within [extra, width-extra]
  // ay + zoom*dy stays within [extra, height-extra]
  let z = Infinity;

  if (b.minDx < 0) z = min(z, availLeft  / (-b.minDx));
  if (b.maxDx > 0) z = min(z, availRight / ( b.maxDx));
  if (b.minDy < 0) z = min(z, availUp    / (-b.minDy));
  if (b.maxDy > 0) z = min(z, availDown  / ( b.maxDy));

  if (!isFinite(z)) z = maxZoom; // all bounds are 0 (single node)

  z = constrain(z, minZoom, maxZoom);
  zoom = lerp(zoom, z, 0.12);
}


// Compute bounds in tidy-world space.
function computeTidyBounds() {
  if (nodes.length === 0) return null;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let n of nodes) {
    const x = n.tidy.x;
    const y = n.tidy.y;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY };
}

// Smooth zoom (optional but recommended).
let zoom = 1.0;
// Path highlight globals
let pathHighlightTimer = null;
let pathHighlightIndex = 0;
let pathAnimation = null; // { path, startFrame, startTime, until, totalFrames }
const PATH_ANIMATION_FRAMES = 20;
function updateZoomToFit() {
  const b = computeTidyBounds();
  if (!b) return;

  const w = max(1e-6, b.maxX - b.minX);
  const h = max(1e-6, b.maxY - b.minY);

  const availW = max(1e-6, width - 2 * fitMargin);
  const availH = max(1e-6, height - 2 * fitMargin);

  let desired = min(availW / w, availH / h);
  desired = constrain(desired, minZoom, maxZoom);

  // smooth
  zoom = lerp(zoom, desired, 0.12);
}

/**
 * Render and update the entire tree (tidy only), with zoom-to-fit anchored at root.
 */
function renderTree() {
  push();

  const root = nodes[0];

  if (!isPaused) {
    updateTidyTreePhysics();
    if (root) updateZoomToFitAnchoredAtRoot(root);
  }

  // Update path animation: progressively reveal nodes in the active path
  if (pathAnimation) {
    const framesElapsed = frameCount - pathAnimation.startFrame;
    const total = pathAnimation.totalFrames || PATH_ANIMATION_FRAMES;
    const frac = constrain(framesElapsed / total, 0, 1);
    const L = pathAnimation.path.length;
    // number of nodes to highlight so far (at least 1 -> show root immediately)
    const k = Math.max(1, Math.round(frac * L));
    const until = pathAnimation.until;

    // Clear highlight for nodes not in the path so only path nodes are highlighted
    for (const n of nodes) {
      if (pathAnimation.path.indexOf(n) === -1) {
        // only clear if existing highlight has expired or is not part of this path
        if (!n._highlightUntil || Date.now() >= n._highlightUntil) n._highlightUntil = 0;
      }
    }

    // Set highlight for first k nodes of the path (root-first)
    for (let i = 0; i < k; i++) {
      const n = pathAnimation.path[i];
      if (n) n._highlightUntil = until;
    }

    // If animation finished, leave pathAnimation until 'until' passes; then clear
    if (framesElapsed >= total) {
      // mark completed; we keep pathAnimation object so highlights remain until `until`
      pathAnimation.completed = true;
      // If the until time has passed, clear animation
      if (Date.now() >= pathAnimation.until) pathAnimation = null;
    }
  }

  // if (root) {
  //   const ax = rootScreenAnchor.x();
  //   const ay = rootScreenAnchor.y();

    translate(0, -20);
  //   scale(zoom);
  //   translate(-root.tidy.x, -root.tidy.y);
  // }

  for (let n of nodes) n.displayConnection();
  for (let n of nodes) n.display();

  pop();
}


/**
 * Horizontal Spring Physics for High-Res (Tidy) Mode
 */
function updateTidyTreePhysics() {
  for (let n of nodes) {
    // Smooth X transition to tidy.targetX
    let displacement = n.tidy.targetX - n.tidy.x;
    let springForce = displacement * k;
    let dampingForce = n.tidy.vx * damping;
    let ax = springForce - dampingForce;
    n.tidy.vx += ax;
    n.tidy.x += n.tidy.vx;

    // Snap Y to depth lanes
    let targetY = 80 + n.depth * verticalSpacing;
    n.tidy.y = lerp(n.tidy.y, targetY, 0.1);
  }
}

function calculateIdealPositions() {
  if (nodes.length === 0) return;
  for (let n of nodes) n.tidy.relX = 0;
  positionSubtree(nodes[0]);
  setAbsoluteX(nodes[0], width / 2, 0);
  resolveTopologyOverlaps();
}

function resolveTopologyOverlaps() {
  const maxIters = 8;
  for (let iter = 0; iter < maxIters; iter++) {
    let changed = false;
    for (let parent of nodes) {
      let children = nodes.filter(n => n.parent === parent);
      if (children.length <= 1) continue;

      children.sort((a, b) => a.tidy.targetX - b.tidy.targetX);

      for (let i = 1; i < children.length; i++) {
        let left = children[i - 1];
        let right = children[i];
        let shift = calculateShift(left, right);
        if (shift > 1e-6) {
          for (let j = i; j < children.length; j++) children[j].tidy.relX += shift;
          for (let j = i; j < children.length; j++) setAbsoluteX(children[j], parent.tidy.targetX, 0);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
}

function positionSubtree(root) {
  let children = nodes.filter(n => n.parent === root);
  if (children.length === 0) return;

  for (let child of children) positionSubtree(child);

  if (children.length > 1) {
    for (let i = 1; i < children.length; i++) {
      let shift = calculateShift(children[i - 1], children[i]);
      children[i].tidy.relX += shift;
    }
    let center = (children[0].tidy.relX + children[children.length - 1].tidy.relX) / 2;
    for (let child of children) child.tidy.relX -= center;
  }
}

function calculateShift(leftNode, rightNode) {
  let leftContour = {}, rightContour = {};
  getContour(leftNode, 0, 0, leftContour, "right");
  getContour(rightNode, 0, 0, rightContour, "left");

  let maxOverlap = 0;
  for (let d in leftContour) {
    if (rightContour[d] !== undefined) {
      let overlap = leftContour[d] - rightContour[d] + nodeGap;
      if (overlap > maxOverlap) maxOverlap = overlap;
    }
  }
  return maxOverlap;
}

function getContour(node, currentX, depth, contour, side) {
  let x = currentX + node.tidy.relX;
  contour[depth] =
    contour[depth] === undefined
      ? x
      : side === "left"
        ? min(contour[depth], x)
        : max(contour[depth], x);

  let children = nodes.filter(n => n.parent === node);
  for (let child of children) getContour(child, x, depth + 1, contour, side);
}

function setAbsoluteX(node, parentAbsX, currentRelX) {
  let myAbsX = parentAbsX + currentRelX + node.tidy.relX;
  node.tidy.targetX = myAbsX;

  let children = nodes.filter(n => n.parent === node);
  for (let child of children) setAbsoluteX(child, myAbsX, 0);
}

function resetTree() {
  let startID;
  if (strategy instanceof TokenStrategy) startID = [];
  else if (strategy instanceof DeweyStrategy) startID = [0];
  else if (strategy instanceof BinaryExpStrategy) startID = 0n;
  else startID = "0";
  nodes = [new Node(startID, null, 0)];
  zoom = 1.0;
  // Node constructor initializes root tidy positions based on parent === null

  // Build the first 16 nodes using the current growthModel
  while (nodes.length < 16) {
    // addNewNode is defined in sketch.js and will use growthModel
    addNewNode();
  }

  // Ensure layout is computed for the initial set
  calculateIdealPositions();

  // (Re)start the per-second path traversal timer. `pathTimer` and
  // `lastPaths` are globals declared in sketch.js.

  // Start or restart the path-highlighting timer which cycles through the
  // ancestor paths for each of the last 8 nodes and highlights them once
  // per second. Use a separate timer so the logging timer (if any) is
  // unaffected.
  try {
    if (typeof pathHighlightTimer !== 'undefined' && pathHighlightTimer) clearInterval(pathHighlightTimer);
  } catch (e) {
    // ignore if undefined
  }

  // Compute paths fresh and start the interval to animate them.
  pathHighlightIndex = 0;
  let highlightPaths = computePathsForLastN(8);
  if (pathHighlightTimer) clearInterval(pathHighlightTimer);
  pathHighlightTimer = setInterval(() => {
    // Recompute each tick in case the tree changed
    highlightPaths = computePathsForLastN(8);
    if (!highlightPaths || highlightPaths.length === 0) return;
    const path = highlightPaths[pathHighlightIndex % highlightPaths.length];
    pathHighlightIndex = (pathHighlightIndex + 1) % Math.max(1, highlightPaths.length);
    const startFrame = frameCount;
    const startTime = Date.now();
    const until = startTime + 1000; // keep highlights for the remainder of the second

    // Start a frame-based animation that will progressively reveal nodes
    pathAnimation = {
      path: path.slice(),
      startFrame: startFrame,
      startTime: startTime,
      until: until,
      totalFrames: PATH_ANIMATION_FRAMES,
      completed: false
    };

    // Immediately clear highlights for nodes not in the upcoming path so only
    // path nodes will appear during the animation.
    for (const n of nodes) {
      if (path.indexOf(n) === -1) n._highlightUntil = 0;
    }
  }, 1000);

  createLoop({ duration: 800.0 / 30.0, gif: true })

}

// Compute all root-to-leaf paths as arrays of Node objects.
function computeRootToLeafPaths() {
  if (!nodes || nodes.length === 0) return [];
  // Find leaves (nodes with no children)
  const leaves = nodes.filter(n => nodes.filter(c => c.parent === n).length === 0);
  const paths = [];
  for (const leaf of leaves) {
    const path = [];
    let cur = leaf;
    while (cur) {
      path.push(cur);
      cur = cur.parent;
    }
    path.reverse();
    paths.push(path);
  }
  return paths;
}

// Compute ancestor paths (root->node arrays) for the last `n` nodes in the
// `nodes` array. Each path is the sequence of Node objects from root to the
// selected node.
function computePathsForLastN(n) {
  if (!nodes || nodes.length === 0) return [];
  const start = Math.max(0, nodes.length - n);
  const out = [];
  for (let i = start; i < nodes.length; i++) {
    const node = nodes[i];
    // Build a reverse-ordered path (leaf -> ... -> root) but interleave
    // earlier siblings: for each parent, before adding the parent, add the
    // parent's children that come before the child on the path.
    const rev = [];
    let cur = node;
    rev.push(cur);
    while (cur && cur.parent) {
      const p = cur.parent;
      // children in creation/insertion order
      const children = nodes.filter(n => n.parent === p);
      const idx = children.indexOf(cur);
      // add earlier siblings (0..idx-1) in order
      for (let j = 0; j < idx; j++) {
        const sibling = children[j];
        if (rev.indexOf(sibling) === -1) rev.push(sibling);
      }
      // add the parent (once)
      if (rev.indexOf(p) === -1) rev.push(p);
      cur = p;
    }
    // reverse to root-first order
    rev.reverse();

    // Sort this path's nodes by the length of their `pathID` (ascending).
    // Tie-break by the last value in the `pathID` array.
    rev.sort((A, B) => {
      const la = (A.pathID && A.pathID.length) || 0;
      const lb = (B.pathID && B.pathID.length) || 0;
      if (la !== lb) return la - lb;
      const aLast = la > 0 ? Number(A.pathID[la - 1]) : 0;
      const bLast = lb > 0 ? Number(B.pathID[lb - 1]) : 0;
      return aLast - bLast;
    });

    out.push(rev);
  }
  return out;
}
