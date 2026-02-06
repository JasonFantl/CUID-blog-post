/**
 * --- MAIN FILE ---
 * Entry point, global state, and positioning logic.
 */

let nodes = [];
let strategy;
let mode = 0;
let nodeRadiusBase = 12;
let verticalSpacing = 75;
let nodeGap = 35;
let addPerFrame = 10;
let isPaused = false;
let isLowRes = false;
let isEncoded = true;

const k = 0.12;
const damping = 2 * Math.sqrt(k);

function setup() {
  createCanvas(1200, 800);
  strategy = new DeweyStrategy();
  resetTree();
}

function draw() {
  background(253);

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

    if (frameCount % addPerFrame === 0) {
      strategy.executeAddNode();
      calculateIdealPositions();
    }
  }

  for (let n of nodes) n.displayConnection();
  for (let n of nodes) n.display();
  pop();

  displayUI();
}

function calculateIdealPositions() {
  if (nodes.length === 0) return;
  for (let n of nodes) n.relX = 0;
  positionSubtree(nodes[0]);
  setAbsoluteX(nodes[0], width / 2, 0);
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

function keyPressed() {
  if (key === ' ') isPaused = !isPaused;
  if (key.toLowerCase() === 'v') isLowRes = !isLowRes;
  if (key.toLowerCase() === 'l') { isEncoded = !isEncoded; resetTree(); }
  let kVal = parseInt(key);
  if (kVal >= 1 && kVal <= 4) { mode = kVal - 1; resetTree(); }
  if (key.toLowerCase() === 's') {
    if (strategy instanceof DeweyStrategy) strategy = new BinaryExpStrategy();
    else if (strategy instanceof BinaryExpStrategy) strategy = new BitFlipStrategy();
    else if (strategy instanceof BitFlipStrategy) strategy = new TokenStrategy();
    else strategy = new DeweyStrategy();
    resetTree();
  }
}