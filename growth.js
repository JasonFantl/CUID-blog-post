class GrowthModel {
  getParent() { return nodes[0]; }
  getName() { return 'GrowthModel'; }
}

class RootGrowth extends GrowthModel {
  getParent() { return nodes[0]; }
  getName() { return 'RootGrowth'; }
}

class ChainGrowth extends GrowthModel {
  getParent() { return nodes[nodes.length - 1]; }
  getName() { return 'ChainGrowth'; }
}

class RandomGrowth extends GrowthModel {
  getParent() {
    return random(nodes);
  }
  getName() { return 'RandomGrowth'; }
}

class PreferentialGrowth extends GrowthModel {
  getParent() {
    // Weight selection based on degree (number of connections)
    // In a tree, degree is (children + 1), except for root which is just children
    let totalDegree = 0;
    let weights = nodes.map(n => {
      let degree = nodes.filter(child => child.parent === n).length + 1;
      totalDegree += degree;
      return degree;
    });

    let r = random(totalDegree);
    let sum = 0;
    for (let i = 0; i < nodes.length; i++) {
      sum += weights[i];
      if (r <= sum) return nodes[i];
    }
    return nodes[0];
  }
  getName() { return 'PreferentialGrowth'; }
}

class OptimizationGrowth extends GrowthModel {
  constructor(isWorst) {
    super();
    this.isWorst = isWorst;
  }
  getParent() {
    return nodes.reduce((best, curr) => {
      let weightCurr = strategy.predictWeight(curr);
      let weightBest = strategy.predictWeight(best);
      
      let better = this.isWorst ? (weightCurr > weightBest) : (weightCurr < weightBest);
      if (weightCurr === weightBest) {
        // Tie-break with path length
        return curr.depth < best.depth ? curr : best;
      }
      return better ? curr : best;
    });
  }
  getName() { return this.isWorst ? 'Optimization (Worst)' : 'Optimization (Best)'; }
}

// Fitness-based growth: each node has a fitness score (0..1) that determines
// the probability it will be chosen as the parent for the next node.
// If a node doesn't have a `fitness` property yet, we lazily assign one
// uniformly in [0.1, 1.0]. You can override this elsewhere (for example in
// the Node constructor) to set a different distribution.
class FitnessGrowth extends GrowthModel {
  getParent() {
    if (nodes.length === 0) return null;
    // Ensure every node has a fitness value
    let fitnesses = nodes.map(n => {
      if (n.fitness === undefined || n.fitness === null) {
        // give a small floor so no node has zero probability
        n.fitness = random(0.1, 1.0);
      }
      return n.fitness;
    });

    let total = fitnesses.reduce((s, v) => s + v, 0);
    let r = random(total);
    let acc = 0;
    for (let i = 0; i < nodes.length; i++) {
      acc += fitnesses[i];
      if (r <= acc) return nodes[i];
    }
    return nodes[0];
  }
  getName() { return 'FitnessGrowth'; }
}

// Exponential-fitness growth: fitnesses are sampled from an exponential
// distribution with rate parameter `lambda` (default 1.0). Fitness values
// are positive reals and used as selection weights just like in
// `FitnessGrowth`.
class ExponentialFitnessGrowth extends GrowthModel {
  constructor(lambda = 1.0) {
    super();
    this.lambda = lambda;
  }

  getParent() {
    if (nodes.length === 0) return null;

    // Ensure every node has a fitness value sampled from Exponential(lambda)
    let fitnesses = nodes.map(n => {
      if (n.fitness === undefined || n.fitness === null) {
        // sample U ~ Uniform(0,1), then Exp = -ln(U)/lambda
        let u = random();
        // guard against u==0
        u = Math.max(u, 1e-12);
        n.fitness = Math.max(1e-12, -Math.log(u) / this.lambda);
      }
      return n.fitness;
    });

    let total = fitnesses.reduce((s, v) => s + v, 0);
    let r = random(total);
    let acc = 0;
    for (let i = 0; i < nodes.length; i++) {
      acc += fitnesses[i];
      if (r <= acc) return nodes[i];
    }
    return nodes[0];
  }

  getName() { return `ExponentialFitness(λ=${this.lambda})`; }
}