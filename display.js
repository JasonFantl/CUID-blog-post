/**
 * --- DISPLAY CODE ---
 * Handles the visual rendering of nodes, connections, and UI.
 */

class Node {
  constructor(id, parent, indexInParent = 0) {
    // Minimal persistent topology data
    this.id = id;
    this.parent = parent;
    this.depth = parent ? parent.depth + 1 : 0;
    this.pathID = parent ? [...parent.pathID, indexInParent] : [0];
    this.weight = strategy.getWeight(this.id);

    // Separate namespaces for layout/physics state
    // tidy: used for high-res (tidy-tree) positions and horizontal springs
    // positions are initialized externally (e.g. in addNewNode or resetTree)
    // Initialize tidy positions based on parent (or center for root)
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
    };

    // force: used for low-res force-directed layout
    // Initialize force positions based on parent (or center for root)
    let initForceX = 0;
    let initForceY = 80 + this.depth * verticalSpacing;
    if (this.parent) {
      // Place new node at the desired distance from parent but in a random direction
      const angle = random(0, TWO_PI);
      initForceX = this.parent.force ? this.parent.force.x + cos(angle) * verticalSpacing : initTidyX;
      initForceY = this.parent.force ? this.parent.force.y + sin(angle) * verticalSpacing : initTidyY;
    } else {
      initForceX = width / 2;
      initForceY = height / 2;
    }

    this.force = {
      x: initForceX,
      y: initForceY,
      vx: 0,
      vy: 0
    };
  }

  display() {
    if (isLowRes) this.displayLowRes();
    else this.displayNode();
  }

  displayConnection() {
    if (!this.parent) return;
    let px = isLowRes ? this.parent.force.x : this.parent.tidy.x;
    let py = isLowRes ? this.parent.force.y : this.parent.tidy.y;
    let cx = isLowRes ? this.force.x : this.tidy.x;
    let cy = isLowRes ? this.force.y : this.tidy.y;

    if (isLowRes) {
      stroke(180);
      strokeWeight(1.5);
      line(px, py, cx, cy);
    } else {
      stroke(60, 75, 90, 200);
      strokeWeight(1.2 + this.weight * 0.35);
      noFill();
      bezier(px, py, px, cy - verticalSpacing * 0.45, cx, cy - verticalSpacing * 0.55, cx, cy);
    }
  }

  displayLowRes() {
    noStroke();
    fill(0);
    ellipse(this.force.x, this.force.y, 10, 10);
  }

  displayNode() {
    let weightNorm = map(this.weight, 1, 15, 0, 1);
    let startColor = color(200, 220, 240),
        midColor = color(255, 180, 50),
        endColor = color(220, 50, 50);
    let nodeColor = (weightNorm < 0.5) 
      ? lerpColor(startColor, midColor, weightNorm * 2) 
      : lerpColor(midColor, endColor, (weightNorm - 0.5) * 2);
    
    let dR = nodeRadiusBase + (this.weight * 2.5);
    let label = strategy.toString(this.id);
    let cx = this.tidy.x;
    let cy = this.tidy.y;

    stroke(20); strokeWeight(1.8); fill(nodeColor);
    ellipse(cx, cy, dR, dR);

    let labelY = cy - (dR / 2 + 5);
    stroke(255); strokeWeight(4); textAlign(CENTER, BOTTOM); textSize(11); textStyle(BOLD);
    text(label, cx, labelY);
    noStroke(); fill(20); text(label, cx, labelY);

    fill(0); textSize(9); textStyle(NORMAL); textAlign(CENTER, CENTER);
    text(this.weight.toFixed(0), cx, cy);
  }
}

function displayUI() {
  noStroke();
  fill(40);
  textAlign(LEFT, TOP);

  let controls = [
    "['L'] Weight: " + (isEncoded ? "Elias Omega" : "Simplified"),
    "['V'] Toggle Low-Res (Force-Directed): " + (isLowRes ? "ON" : "OFF"),
    "[Space] " + (isPaused ? "RESUME" : "PAUSE")
  ];

  fill(100);
  for (let i = 0; i < controls.length; i++) {
    text(controls[i], 25, 50 + (i * 20));
  }
}

// Render and update the entire tree.
function renderTree() {
  push();
  if (isLowRes) {
    // Center view for Force-Directed Graph
    translate(width / 2, height / 2);
    scale(0.4);
    translate(-width / 2, -height / 2);
    
    if (!isPaused) applyForceDirectedPhysics();
  } else {
    if (!isPaused) updateTidyTreePhysics();
  }

  for (let n of nodes) n.displayConnection();
  for (let n of nodes) n.display();
  pop();
}

/**
 * Force-Directed Logic for Low-Res Mode
 */
function applyForceDirectedPhysics() {
  const repulsion = 1200;
  const springK = 0.08;
  const restLen = 70;
  const friction = 0.8;

  // 1. Repulsion between all nodes (use force-space)
  // Safety limits to prevent exploding velocities when nodes coincide
  const minSeparation = 8; // px
  const maxRepulsion = 200; // cap repulsive force magnitude per pair
  const maxVelocity = 80; // cap per-node velocity

  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      let dx = nodes[i].force.x - nodes[j].force.x;
      let dy = nodes[i].force.y - nodes[j].force.y;
      let d2 = dx * dx + dy * dy;
      // avoid division by very small numbers
      let minD2 = minSeparation * minSeparation;
      if (d2 < minD2) d2 = minD2;
      let f = repulsion / d2;
      // cap repulsive force to avoid extreme impulses
      f = min(f, maxRepulsion);
      let angle = atan2(dy, dx);
      let fx = cos(angle) * f;
      let fy = sin(angle) * f;

      nodes[i].force.vx += fx; nodes[i].force.vy += fy;
      nodes[j].force.vx -= fx; nodes[j].force.vy -= fy;

      // clamp velocities to sane range to avoid 'flying' nodes
      nodes[i].force.vx = constrain(nodes[i].force.vx, -maxVelocity, maxVelocity);
      nodes[i].force.vy = constrain(nodes[i].force.vy, -maxVelocity, maxVelocity);
      nodes[j].force.vx = constrain(nodes[j].force.vx, -maxVelocity, maxVelocity);
      nodes[j].force.vy = constrain(nodes[j].force.vy, -maxVelocity, maxVelocity);
    }
  }

  // 2. Attraction between parent and children
  for (let n of nodes) {
    if (!n.parent) {
      // Anchor Root
      n.force.x = width / 2;
      n.force.y = height / 2;
      n.force.vx = 0; n.force.vy = 0;
      continue;
    }
    let dx = n.parent.force.x - n.force.x;
    let dy = n.parent.force.y - n.force.y;
    let dist = sqrt(dx * dx + dy * dy);
    let f = (dist - restLen) * springK;
    // cap spring force
    const maxSpring = 150;
    f = constrain(f, -maxSpring, maxSpring);
    let angle = atan2(dy, dx);

    n.force.vx += cos(angle) * f;
    n.force.vy += sin(angle) * f;

    // clamp velocities before applying movement
    n.force.vx = constrain(n.force.vx, -maxVelocity, maxVelocity);
    n.force.vy = constrain(n.force.vy, -maxVelocity, maxVelocity);

    // Apply movement and friction
    n.force.x += n.force.vx;
    n.force.y += n.force.vy;
    n.force.vx *= friction;
    n.force.vy *= friction;
  }
}

/**
 * Horizontal Spring Physics for High-Res Mode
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
    n.tidy.vy = 0; 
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
  getContour(leftNode, 0, 0, leftContour, 'right');
  getContour(rightNode, 0, 0, rightContour, 'left');
  let maxOverlap = 0;
  for (let d in leftContour) {
    if (rightContour[d] !== undefined) {
      let overlap = (leftContour[d] - rightContour[d]) + nodeGap;
      if (overlap > maxOverlap) maxOverlap = overlap;
    }
  }
  return maxOverlap;
}

function getContour(node, currentX, depth, contour, side) {
  let x = currentX + node.tidy.relX;
  contour[depth] = (contour[depth] === undefined) ? x : (side === 'left' ? min(contour[depth], x) : max(contour[depth], x));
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
  if (strategy instanceof TokenStrategy) startID = [{ t: 0, h: 0 }];
  else if (strategy instanceof DeweyStrategy) startID = [0];
  else if (strategy instanceof BinaryExpStrategy) startID = 0n;
  else startID = "0";
  
  // Center start for both modes
  nodes = [new Node(startID, null, 0)];
  // Node constructor initializes root positions based on parent === null
}