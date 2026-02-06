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

  textSize(18); textStyle(BOLD);
  let modeNames = ["1: Root Mode", "2: Chain Mode", "3: Worst Case", "4: Best Case"];
  text("ACTIVE: " + modeNames[mode], 25, 25);

  textSize(14); textStyle(NORMAL);
  text("STRATEGY: " + strategy.constructor.name, 25, 50);

  let controls = [
    "[1-4] Switch Placement Mode",
    "['S'] Cycle Strategy",
    "['L'] Weight: " + (isEncoded ? "Elias Omega" : "Simplified"),
    "['V'] Toggle Low-Res Zoom: " + (isLowRes ? "ON" : "OFF"),
    "[Space] " + (isPaused ? "RESUME" : "PAUSE")
  ];

  fill(100);
  for (let i = 0; i < controls.length; i++) {
    text(controls[i], 25, 80 + (i * 20));
  }
}