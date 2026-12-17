export function cardValue(card) {
  return { "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8,
    "9": 9, T: 10, J: 11, Q: 12, K: 13, A: 14 }[card.rank];
}

function combinations(cards, size, start = 0, prefix = [], out = []) {
  if (prefix.length === size) return out.push(prefix);
  for (let i = start; i <= cards.length - (size - prefix.length); i++) {
    combinations(cards, size, i + 1, [...prefix, cards[i]], out);
  }
  return out;
}

export function evaluateFive(cards) {
  const values = cards.map(cardValue).sort((a, b) => b - a);
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flushSuit = cards.find(card => cards.filter(c => c.suit === card.suit).length >= 5)?.suit;
  const flushCards = flushSuit ? cards.filter(card => card.suit === flushSuit).map(cardValue).sort((a, b) => b - a) : [];
  const unique = [...new Set(values)].sort((a, b) => b - a);
  const uniqueFlush = [...new Set(flushCards)].sort((a, b) => b - a);

  function straightHigh(list) {
    const nums = [...new Set(list)];
    if (nums.includes(14)) nums.push(1);
    nums.sort((a, b) => b - a);
    for (let i = 0; i <= nums.length - 5; i++) {
      if (nums[i] - nums[i + 4] === 4) return nums[i];
    }
    return 0;
  }

  const straightFlush = straightHigh(uniqueFlush);
  if (straightFlush) return { category: 8, tiebreak: [straightFlush], name: "Straight Flush" };
  if (groups[0]?.[1] === 4) {
    const four = groups[0][0];
    const kicker = values.find(value => value !== four);
    return { category: 7, tiebreak: [four, kicker], name: "Four of a Kind" };
  }
  if (groups[0]?.[1] === 3 && groups[1]?.[1] >= 2) {
    return { category: 6, tiebreak: [groups[0][0], groups[1][0]], name: "Full House" };
  }
  if (flushCards.length >= 5) {
    return { category: 5, tiebreak: flushCards.slice(0, 5), name: "Flush" };
  }
  const straight = straightHigh(unique);
  if (straight) return { category: 4, tiebreak: [straight], name: "Straight" };
  if (groups[0]?.[1] === 3) {
    const triple = groups[0][0];
    const kickers = values.filter(value => value !== triple).slice(0, 2);
    return { category: 3, tiebreak: [triple, ...kickers], name: "Three of a Kind" };
  }
  const pairs = groups.filter(group => group[1] === 2).map(group => group[0]);
  if (pairs.length >= 2) {
    const kickers = values.find(value => value !== pairs[0] && value !== pairs[1]);
    return { category: 2, tiebreak: [pairs[0], pairs[1], kickers], name: "Two Pair" };
  }
  if (pairs.length === 1) {
    const pair = pairs[0];
    const kickers = values.filter(value => value !== pair).slice(0, 3);
    return { category: 1, tiebreak: [pair, ...kickers], name: "One Pair" };
  }
  return { category: 0, tiebreak: values.slice(0, 5), name: "High Card" };
}

export function evaluate(cards) {
  if (cards.length < 5) return evaluateFive(cards);
  let best = null;
  for (const five of combinations(cards, 5)) {
    const result = evaluateFive(five);
    if (!best || compareEvaluations(result, best) > 0) best = result;
  }
  return best;
}

export function compareEvaluations(a, b) {
  if (a.category !== b.category) return a.category - b.category;
  for (let i = 0; i < Math.max(a.tiebreak.length, b.tiebreak.length); i++) {
    const diff = (a.tiebreak[i] || 0) - (b.tiebreak[i] || 0);
    if (diff) return diff;
  }
  return 0;
}
