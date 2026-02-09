/**
 * --- STRATEGY DEFINITIONS ---
 * Handles the logic for ID generation, comparison, and weight.
 */

class TreeStrategy {
  getWeight(id) { return 0; }
  toString(id) { return id.toString(); }
  
  // Helper for Growth Models to "look ahead" at weights
  predictWeight(parentNode) {
    let count = nodes.filter(n => n.parent === parentNode).length;
    let nextID = this.generateID(parentNode, count);
    return this.getWeight(nextID);
  }
  getName() { return this.constructor.name; }
}

class DeweyStrategy extends TreeStrategy {
  generateID(parent, index) { return [...parent.id, index]; }
  toString(id) { return id.join('.'); }
  getWeight(id) {
    if (isEncoded) {
      let partCountEncodingLength = eliasOmegaLength(id.length);
      return id.reduce((acc, p) => acc + eliasOmegaLength(p + 1), partCountEncodingLength);
    } else {
      return id.reduce((acc, p) => acc + (p).toString(2).length, 0);
    }
  }
  getName() { return 'Dewey'; }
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
  getName() { return 'BinaryExp'; }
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
  getName() { return 'BitFlip'; }
}

class TokenStrategy extends TreeStrategy {
  generateID(parent, index) {
    if (parent.id.length === 0) return [{ t: index, h: 0 }];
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
      return id.reduce((acc, t) => acc + (t.t).toString(2).length + (t.h).toString(2).length, 0);
    }
  }
  getName() { return 'Token'; }
}

// Utility for strategies
function eliasOmegaLength(n) {
  if (n <= 0) return 0;
  if (n === 1) return 1;
  let len = n.toString(2).length;
  return len + eliasOmegaLength(len - 1);
}