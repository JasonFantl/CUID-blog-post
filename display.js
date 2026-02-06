/**
 * --- DISPLAY CODE ---
 * Handles the visual rendering of nodes, connections, and UI.
 */

class Node {
  constructor(x, id, parent, indexInParent = 0) {
    this.x = x; this.targetX = x; this.relX = 0; this.vx = 0;
    this.id = id;
    this.parent = parent;
    this.depth = parent ? parent.depth + 1 : 0;
    this.pathID = parent ? [...parent.pathID, indexInParent] : [0];
    this.y = 80 + this.depth * verticalSpacing;
    this.weight = strategy.getWeight(this.id);
  }

  display() {
    if (isLowRes) this.displayLowRes();
    else this.displayNode();
  }

  displayConnection() {
    if (!this.parent) return;
    if (isLowRes) {
      stroke(180);
      strokeWeight(2);
      line(this.parent.x, this.parent.y, this.x, this.y);
    } else {
      stroke(60, 75, 90, 200);
      strokeWeight(1.2 + this.weight * 0.35);
      noFill();
      bezier(this.parent.x, this.parent.y, this.parent.x, this.y - verticalSpacing * 0.45, this.x, this.y - verticalSpacing * 0.55, this.x, this.y);
    }
  }

  displayLowRes() {
    noStroke();
    fill(0);
    ellipse(this.x, this.y, 10, 10);
  }

  displayNode() {
    let weightNorm = map(this.weight, 1, 15, 0, 1);
    let startColor = color(200, 220, 240), midColor = color(255, 180, 50), endColor = color(220, 50, 50);
    let nodeColor = (weightNorm < 0.5) ? lerpColor(startColor, midColor, weightNorm * 2) : lerpColor(midColor, endColor, (weightNorm - 0.5) * 2);
    let dR = nodeRadiusBase + (this.weight * 2.5);
    let label = strategy.toString(this.id);

    stroke(20); strokeWeight(1.8); fill(nodeColor);
    ellipse(this.x, this.y, dR, dR);

    let labelY = this.y - (dR / 2 + 5);
    stroke(255); strokeWeight(4); textAlign(CENTER, BOTTOM); textSize(11); textStyle(BOLD);
    text(label, this.x, labelY);
    noStroke(); fill(20); text(label, this.x, labelY);
    fill(0); textSize(9); textStyle(NORMAL); textAlign(CENTER, CENTER);
    text(this.weight.toFixed(0), this.x, this.y);
  }
}

function displayUI() {
  noStroke();
  fill(40);
  textAlign(LEFT, TOP);

  let controls = [
    "['L'] Weight: " + (isEncoded ? "Elias Omega" : "Simplified"),
    "['V'] Toggle Low-Res Zoom: " + (isLowRes ? "ON" : "OFF"),
    "[Space] " + (isPaused ? "RESUME" : "PAUSE")
  ];

  fill(100);
  for (let i = 0; i < controls.length; i++) {
    text(controls[i], 25, 50 + (i * 20));
  }
}


// Render and update the entire tree.
// This function was moved from `sketch.js` so display-related logic
// (transforms, low-res scaling, node updates, and drawing) is
// centralized in `display.js`.
function renderTree() {
  push();
  if (isLowRes) {
    translate(width / 2, height * 0.1);
    scale(0.4);
    translate(-width / 2, 0);
  }

  if (!isPaused) {
    for (let n of nodes) {
      if (isLowRes) {
        n.x = n.targetX;
        n.vx = 0;
      } else {
        let displacement = n.targetX - n.x;
        let springForce = displacement * k;
        let dampingForce = n.vx * damping;
        let ax = springForce - dampingForce;
        n.vx += ax;
        n.x += n.vx;
      }
    }
  }

  for (let n of nodes) n.displayConnection();
  for (let n of nodes) n.display();
  pop();
}


function calculateIdealPositions() {
  if (nodes.length === 0) return;
  for (let n of nodes) n.relX = 0;
  positionSubtree(nodes[0]);
  setAbsoluteX(nodes[0], width / 2, 0);
  // Fast topology-only post-pass to resolve rare exact overlaps.
  // This ignores node weight/diameter and uses calculateShift + nodeGap.
  resolveTopologyOverlaps();
}

function resolveTopologyOverlaps() {
  const maxIters = 8;
  for (let iter = 0; iter < maxIters; iter++) {
    let changed = false;
    for (let parent of nodes) {
      let children = nodes.filter(n => n.parent === parent);
      if (children.length <= 1) continue;

      children.sort((a, b) => a.targetX - b.targetX);

      for (let i = 1; i < children.length; i++) {
        let left = children[i - 1];
        let right = children[i];
        let shift = calculateShift(left, right);
        if (shift > 1e-6) {
          for (let j = i; j < children.length; j++) children[j].relX += shift;
          for (let j = i; j < children.length; j++) setAbsoluteX(children[j], parent.targetX, 0);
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
      children[i].relX += shift;
    }
    let center = (children[0].relX + children[children.length - 1].relX) / 2;
    for (let child of children) child.relX -= center;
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
  let x = currentX + node.relX;
  contour[depth] = (contour[depth] === undefined) ? x : (side === 'left' ? min(contour[depth], x) : max(contour[depth], x));
  let children = nodes.filter(n => n.parent === node);
  for (let child of children) getContour(child, x, depth + 1, contour, side);
}

function setAbsoluteX(node, parentAbsX, currentRelX) {
  let myAbsX = parentAbsX + currentRelX + node.relX;
  node.targetX = myAbsX;
  let children = nodes.filter(n => n.parent === node);
  for (let child of children) setAbsoluteX(child, myAbsX, 0);
}

function resetTree() {
  let startID;
  if (strategy instanceof TokenStrategy) startID = [{ t: 0, h: 0 }];
  else if (strategy instanceof DeweyStrategy) startID = [0];
  else if (strategy instanceof BinaryExpStrategy) startID = 0n;
  else startID = "0";
  nodes = [new Node(width / 2, startID, null, 0)];
  nodes[0].x = width / 2;
}
