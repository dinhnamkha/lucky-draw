/*
 * lottery.js
 * The fairness-critical core: picking one winner from the pool of employees
 * who have not yet won anything. Uses crypto.getRandomValues (a real CSPRNG)
 * rather than Math.random so the draw cannot be argued to be biased or
 * seed-predictable, and rejection-samples to avoid modulo bias.
 */
(function (global) {
  'use strict';

  // Uniform random integer in [0, max) with no modulo bias.
  function secureRandomInt(max) {
    if (max <= 0) throw new Error('secureRandomInt requires max > 0');
    var range = max;
    var bitsNeeded = Math.ceil(Math.log2(range));
    var bytesNeeded = Math.max(1, Math.ceil(bitsNeeded / 8));
    var mask = Math.pow(2, bitsNeeded) - 1;
    var array = new Uint32Array(1);
    for (;;) {
      crypto.getRandomValues(array);
      var val = array[0] & mask;
      if (val < range) return val;
    }
  }

  function getEligibleEmployees(employees) {
    return employees.filter(function (e) { return !e.isWinner; });
  }

  /**
   * Picks exactly one winner from the still-eligible pool.
   * Caller is responsible for persisting the mutation (storage.js) and
   * recording the winner entry (this function only decides who wins).
   */
  function drawOneWinner(employees) {
    var eligible = getEligibleEmployees(employees);
    if (eligible.length === 0) return null;
    var idx = secureRandomInt(eligible.length);
    return eligible[idx];
  }

  function canDrawPrize(prize, remainingWinnersForPrize, eligibleCount) {
    if (remainingWinnersForPrize <= 0) return { ok: false, reason: 'Giải này đã quay đủ số người.' };
    if (eligibleCount <= 0) return { ok: false, reason: 'Không còn nhân viên nào chưa trúng thưởng để quay.' };
    return { ok: true };
  }

  global.Lottery = {
    secureRandomInt: secureRandomInt,
    getEligibleEmployees: getEligibleEmployees,
    drawOneWinner: drawOneWinner,
    canDrawPrize: canDrawPrize
  };
})(window);
