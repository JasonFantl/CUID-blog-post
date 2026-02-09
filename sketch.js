/**
 * --- MAIN FILE ---
 * Entry point, global state, and positioning logic.
 */

let nodes = [];
let strategy;
let strategyConstructors = [];
let strategyIndex = 0;
let strategySelect;
let growthModel;
let growthModes = [];
let growthModeIndex = 0;
let growthSelect;
let pathTimer = null;
let lastPaths = [];
let nodeRadiusBase = 12;
let verticalSpacing = 75;
let nodeGap = 55;
let addPerFrame = 20;
let isPaused = false;
let isLowRes = false;
let isEncoded = false;

const k = 0.12;
const damping = 2 * Math.sqrt(k);


function setup() {
  createCanvas(600, 400);
    frameRate(30);

  // Initialize strategies as a list of constructors so we can iterate
  // and instantiate a fresh strategy when the user cycles.
  strategyConstructors = [DeweyStrategy, BinaryExpStrategy, BitFlipStrategy, TokenStrategy];
  strategyIndex = 1;
  strategy = new strategyConstructors[strategyIndex]();
  // Create a dropdown to select strategy (instantiates a fresh strategy)
  if (typeof createSelect === 'function') {
    strategySelect = createSelect();
    for (let i = 0; i < strategyConstructors.length; i++) {
      let name = new strategyConstructors[i]().getName();
      strategySelect.option(name, String(i));
    }
    strategySelect.value(String(strategyIndex));
    strategySelect.changed(() => {
      strategyIndex = parseInt(strategySelect.value());
      strategy = new strategyConstructors[strategyIndex]();
      resetTree();
    });
    strategySelect.position(25, 20);
    strategySelect.style('z-index', '1000');
    strategySelect.style('background', 'rgba(255,255,255,0.9)');
  }
  
  // Initialize growth models
  growthModes = [
    new RootGrowth(),
    new ChainGrowth(),
    new OptimizationGrowth(true),  // Worst Case
    new OptimizationGrowth(false), // Best Case
    new RandomGrowth(),
    new PreferentialGrowth(),
    new FitnessGrowth(),
    new AlternatingRecentPairGrowth()
  ];
  // Start with the Optimization (Best) growth model by default
  growthModeIndex = 3;
  growthModel = growthModes[growthModeIndex];
  // Create a dropdown to select growth model (uses existing instances)
  if (typeof createSelect === 'function') {
    growthSelect = createSelect();
    for (let i = 0; i < growthModes.length; i++) {
      growthSelect.option(growthModes[i].getName(), String(i));
    }
    growthSelect.value(String(growthModeIndex));
    growthSelect.changed(() => {
      growthModeIndex = parseInt(growthSelect.value());
      growthModel = growthModes[growthModeIndex];
      resetTree();
    });
    growthSelect.position(150, 20);
    growthSelect.style('z-index', '1000');
    growthSelect.style('background', 'rgba(255,255,255,0.9)');
  }
  
  resetTree();
}

function addNewNode() {
  let parent = growthModel.getParent();
  let siblingCount = nodes.filter(n => n.parent === parent).length;
  let id = strategy.generateID(parent, siblingCount);
  
  // use tidy position of parent for initial placement
  let newNode = new Node(id, parent, siblingCount);
  nodes.push(newNode);
  calculateIdealPositions();
  newNode.tidy.x = newNode.tidy.targetX;
}

function draw() {
  background(255);

  //   if (!isPaused) {
  //     if (frameCount % addPerFrame === 0) {
  //     addNewNode();
  //   }
  // }

  renderTree();
  // displayUI();
}

function keyPressed() {
  if (key === ' ') isPaused = !isPaused;
  if (key.toLowerCase() === 'v') isLowRes = !isLowRes;
  if (key.toLowerCase() === 'l') { isEncoded = !isEncoded; resetTree(); }
}