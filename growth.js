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