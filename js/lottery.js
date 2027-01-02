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

  // Who is the same person. A code may come back written another way (0007, 7, nv-07): compare it without
  // leading zeros, spaces, signs and case. Only an equal name as well makes it the same person.
  // A sign between two numbers stays: 1-11 and 11-1 are different codes.
  function codeKey(id) {
    return String(id).normalize('NFKC').toUpperCase().replace(/\s+/g, '').replace(/(^|\D)0+(?=\d)/g, '$1').replace(/[^\p{L}\p{N}]+/gu, function (sign, at, all) {
      return /\d/.test(all[at - 1] || '') && /\d/.test(all[at + sign.length] || '') ? '-' : '';
    });
  }
  // Codes that look alike: worth asking the admin about, never enough to decide.
  function looseCode(id) { return codeKey(id).replace(/-/g, ''); }
  // Text for searching: Huyền is found however the file writes its accents, and by typing huyen.
  function searchText(text) {
    return String(text).normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
  }
  function searchEmployees(list, term) {
    var wanted = searchText(term || '');
    return !wanted ? list : list.filter(function (e) { return [e.id, e.name, e.department].some(function (text) { return searchText(text).indexOf(wanted) !== -1; }); });
  }
  function personKey(id, name) {
    return codeKey(id) + '\n' + String(name).normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/đ/g, 'd').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }
  // Gives a function that finds the result a person already has (won or given up), or null. One person, one result.
  function resultFinder(winners) {
    var byId = new Map(), byPerson = new Map();
    winners.forEach(function (w) { byId.set(w.employeeId, w); byPerson.set(personKey(w.employeeId, w.employeeName), w); });
    return function (e) { return byId.get(e.id) || byPerson.get(personKey(e.id, e.name)) || null; };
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

  /**
   * Several winners for one turn: every pick is uniformly random among the people still left, nobody twice.
   * Someone who stands in the list under two spellings of one code counts as one person. May return fewer than asked for.
   */
  function drawWinners(eligible, count) {
    var pool = eligible.slice(), chosen = [];
    while (chosen.length < count && pool.length) {
      var one = pool[secureRandomInt(pool.length)], key = personKey(one.id, one.name);
      chosen.push(one);
      pool = pool.filter(function (e) { return e !== one && personKey(e.id, e.name) !== key; });
    }
    return chosen;
  }

  // How many people one press draws for a prize. 1 unless the admin chose more.
  var MAX_PER_DRAW = 10;
  function perDraw(prize) { return Number.isInteger(prize.perDraw) ? Math.max(1, Math.min(MAX_PER_DRAW, prize.perDraw)) : 1; }

  // Whole number from 1 to MAX_QUANTITY, otherwise null. "1.9", "2x" and "1.000" are refused, never cut or rounded.
  var MAX_QUANTITY = 9999;
  function parseQuantity(text) {
    text = String(text == null ? '' : text).trim();
    var n = /^\d+(\.0)?$|^\d+(\.\d+)?e\+?\d+$/i.test(text) ? Number(text) : NaN;
    return Number.isInteger(n) && n >= 1 && n <= MAX_QUANTITY ? n : null;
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
    drawWinners: drawWinners,
    perDraw: perDraw,
    MAX_PER_DRAW: MAX_PER_DRAW,
    canDrawPrize: canDrawPrize,
    codeKey: codeKey,
    looseCode: looseCode,
    searchEmployees: searchEmployees,
    personKey: personKey,
    resultFinder: resultFinder,
    parseQuantity: parseQuantity,
    MAX_QUANTITY: MAX_QUANTITY
  };
})(window);
