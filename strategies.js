/**
 * --- STRATEGY DEFINITIONS ---
 * Handles the logic for ID generation, comparison, and weight.
 */

class TreeStrategy {
  getWeight(id) { return 0; }
  toString(id) { return id.toString(); }

  compareNodes(curr, best, isWorstCase) {
    let cID = this.predictNextID(curr);
    let bID = this.predictNextID(best);
    let cW = this.getWeight(cID);
    let bW = this.getWeight(bID);
    if (cW !== bW) return isWorstCase ? (cW > bW ? 1 : -1) : (cW < bW ? 1 : -1);
    return 0;
  }

  comparePaths(curr, best) {
    let cPath = [...curr.pathID, nodes.filter(n => n.parent === curr).length];
    let bPath = [...best.pathID, nodes.filter(n => n.parent === best).length];
    if (cPath.length !== bPath.length) return cPath.length < bPath.length ? 1 : -1;
    for (let i = 0; i < cPath.length; i++) {
      if (cPath[i] !== bPath[i]) return cPath[i] < bPath[i] ? 1 : -1;
    }
    return 0;
  }

  predictNextID(parentNode) {
    let count = nodes.filter(n => n.parent === parentNode).length;
    return this.generateID(parentNode, count);
  }

  executeAddNode() {
    let parentNode;
    if (mode === 0) parentNode = nodes[0];
    else if (mode === 1) parentNode = nodes[nodes.length - 1];
    else {
      let isWorst = (mode === 2);
      parentNode = nodes.reduce((best, curr) => {
        let result = this.compareNodes(curr, best, isWorst);
        if (result === 0) result = this.comparePaths(curr, best);
        return result > 0 ? curr : best;
      });
    }

    let siblingCount = nodes.filter(n => n.parent === parentNode).length;
    let id = this.generateID(parentNode, siblingCount);
    let newNode = new Node(parentNode.x, id, parentNode, siblingCount);
    nodes.push(newNode);
    calculateIdealPositions();
    newNode.x = newNode.targetX;
  }
}

class DeweyStrategy extends TreeStrategy {
  generateID(parent, index) { return [...parent.id, index]; }
  toString(id) { return id.join('.'); }
  getWeight(id) {
    if (isEncoded) {
      let partCountEncodingLength = eliasOmegaLength(id.length);
      return id.reduce((acc, p) => acc + eliasOmegaLength(p + 1), partCountEncodingLength);
    } else {
      return id.reduce((acc, p) => acc + (p + 1).toString(2).length, 0);
    }
  }
}

class BinaryExpStrategy extends TreeStrategy {
  generateID(parent, index) {
    let n = BigInt(parent.id);
    return (2n ** BigInt(index)) * (2n * n + 1n);
  }
  getWeight(id) {
    if (isEncoded) {
      return eliasOmegaLength(Number(id) + 1);
    } else {
      return id.toString(2).length;
    }
  }
}

class BitFlipStrategy extends TreeStrategy {
  countFlips(idStr) {
    let flips = 0;
    for (let i = 0; i < idStr.length - 1; i++) if (idStr[i] !== idStr[i + 1]) flips++;
    return flips;
  }
  generateID(parent, index) {
    if (parent.id === "0") return "1".repeat(index + 1);
    let flips = this.countFlips(parent.id);
    let bit = (flips % 2 === 0) ? "0" : "1";
    return parent.id + bit.repeat(index + 1);
  }
  getWeight(id) {
    if (isEncoded) {
      return eliasOmegaLength(parseInt(id, 2) + 1);
    } else {
      return id.length;
    }
  }
  toString(id) { return id; }
}

class TokenStrategy extends TreeStrategy {
  generateID(parent, index) {
    let newId = parent.id.map(tuple => ({ ...tuple }));
    if (index === 0) newId[newId.length - 1].h++;
    else newId.push({ t: index, h: 0 });
    return newId;
  }
  toString(id) { return id.map(t => `(${t.t},${t.h})`).join(','); }
  getWeight(id) {
    if (isEncoded) {
      let tokenCountEncodingLength = eliasOmegaLength(id.length);
      return id.reduce((acc, t) => acc + eliasOmegaLength(t.t + 1) + eliasOmegaLength(t.h + 1), tokenCountEncodingLength);
    } else {
      return id.reduce((acc, t) => acc + (t.t + 1).toString(2).length + (t.h + 1).toString(2).length, 0);
    }
  }
}

// Utility for strategies
function eliasOmegaLength(n) {
  if (n <= 0) return 0;
  if (n === 1) return 1;
  let len = n.toString(2).length;
  return len + eliasOmegaLength(len - 1);
}