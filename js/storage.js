/*
 * storage.js
 * Thin Promise wrapper around IndexedDB. Everything the app needs to survive
 * a page reload or browser restart lives here: employees, prizes, winners,
 * event settings, and uploaded logo/audio blobs.
 */
(function (global) {
  'use strict';

  var DB_NAME = 'TetLuckyDraw2027';
  var DB_VERSION = 1;
  var STORES = ['employees', 'prizes', 'winners', 'settings', 'media'];

  // "Quay thử" runs on a throw-away copy: every read and write goes to a second database until it ends.
  var REHEARSAL_DB = DB_NAME + 'QuayThu';
  var current = DB_NAME, connections = {};

  function openDB() {
    var name = current;
    if (connections[name]) return connections[name];
    connections[name] = new Promise(function (resolve, reject) {
      var req = indexedDB.open(name, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('employees')) db.createObjectStore('employees', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('prizes')) db.createObjectStore('prizes', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('winners')) db.createObjectStore('winners', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'key' });
      };
      req.onsuccess = function () {
        // The copy may be deleted at any time, also from another tab; never the real data.
        if (name === REHEARSAL_DB) req.result.onversionchange = function () { req.result.close(); delete connections[name]; };
        resolve(req.result);
      };
      req.onerror = function () { reject(req.error); };
    });
    return connections[name];
  }

  function tx(storeName, mode) {
    return openDB().then(function (db) {
      return db.transaction(storeName, mode).objectStore(storeName);
    });
  }

  function reqToPromise(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  var Storage = {
    // Resolve only after transaction commit, including multi-store changes.
    async atomic(names, work) {
      var db = await openDB();
      return new Promise(function (resolve, reject) {
        var transaction = db.transaction(names, 'readwrite');
        var result;
        transaction.oncomplete = function () { resolve(result); };
        transaction.onabort = function () { reject(transaction.error || new Error('Không thể lưu dữ liệu.')); };
        transaction.onerror = function () { /* onabort reports the final outcome */ };
        try { result = work(transaction); } catch (err) { transaction.abort(); reject(err); }
      });
    },
    async snapshot() {
      var db = await openDB();
      return new Promise(function (resolve, reject) {
        var transaction = db.transaction(STORES, 'readonly'), data = {};
        STORES.forEach(function (name) {
          transaction.objectStore(name).getAll().onsuccess = function (e) { data[name] = e.target.result; };
        });
        transaction.oncomplete = function () { resolve(data); };
        transaction.onabort = function () { reject(transaction.error); };
      });
    },
    async replaceSnapshot(data) {
      return this.atomic(STORES, function (transaction) {
        STORES.forEach(function (name) {
          var store = transaction.objectStore(name);
          store.clear();
          data[name].forEach(function (row) { store.put(row); });
        });
      });
    },
    async startRehearsal(data) {
      current = REHEARSAL_DB;
      try { await this.replaceSnapshot(data); } catch (error) { this.endRehearsal(); throw error; }
    },
    // Back to the real data at once. Also clears what a closed or crashed tab left behind.
    endRehearsal() {
      current = DB_NAME;
      delete connections[REHEARSAL_DB];
      indexedDB.deleteDatabase(REHEARSAL_DB);
    },
    // One winner, or an array with everybody of one turn. All of them are saved, or none. The first one carries the ID of the open draw.
    async commitWinner(winner) {
      var group = [].concat(winner), outcome = {};
      // A conflict can never succeed on retry, unlike a disk/quota failure.
      function conflict(transaction, message) { outcome.conflict = new Error(message); outcome.conflict.unrecoverable = true; transaction.abort(); }
      try { await this.atomic(['employees', 'prizes', 'winners', 'settings'], function (transaction) {
        var employees = transaction.objectStore('employees'), winners = transaction.objectStore('winners');
        winners.getAll().onsuccess = function (event) {
          var records = event.target.result;
          var saved = group.map(function (w) { return records.find(function (r) { return r.id === w.id; }); });
          if (saved[0]) { outcome.saved = saved.filter(Boolean); return; }
          // Only the draw that is still open may be saved: another tab may have finished it, and its result may be deleted since.
          transaction.objectStore('settings').get('pendingDraw').onsuccess = function (event) {
          if (!event.target.result || event.target.result.value.id !== group[0].id) { conflict(transaction, 'Lượt quay này đã được xử lý ở tab khác.'); return; }
          employees.getAll().onsuccess = function (event) {
            var people = group.map(function (w) { return event.target.result.find(function (e) { return e.id === w.employeeId; }); });
            if (people.some(function (e) { return !e; })) { conflict(transaction, 'Nhân viên này không còn trong danh sách.'); return; }
            if (people.some(function (e) { return e.isWinner; })) { conflict(transaction, 'Người này đã có kết quả trước đó.'); return; }
            transaction.objectStore('prizes').get(group[0].prizeId).onsuccess = function (event) {
              var prize = event.target.result;
              if (!prize) { conflict(transaction, 'Giải này không còn trong danh sách.'); return; }
              if (records.filter(function (w) { return w.prizeId === prize.id && w.status !== 'yielded'; }).length + group.length > prize.quantity) { conflict(transaction, 'Giải này đã trao đủ số suất.'); return; }
              for (var i = 0; i < group.length; i++) {
                if (Lottery.resultFinder(records)(people[i])) { conflict(transaction, 'Người này đã có kết quả trước đó.'); return; }
                group[i].winnerOrder = records.filter(function (w) { return w.prizeId === prize.id; }).length + 1;
                records.push(group[i]);
                Object.assign(people[i], { isWinner: true, winnerPrizeId: prize.id, winnerStatus: 'won' });
                employees.put(people[i]); winners.put(group[i]);
              }
              transaction.objectStore('settings').delete('pendingDraw');
              outcome.saved = group;
            };
          };
          };
        };
      }); } catch (error) { throw outcome.conflict || error; }
      return Array.isArray(winner) ? outcome.saved : outcome.saved[0];
    },
    async getAll(storeName) {
      var store = await tx(storeName, 'readonly');
      return reqToPromise(store.getAll());
    },
    async get(storeName, key) {
      var store = await tx(storeName, 'readonly');
      return reqToPromise(store.get(key));
    },
    async put(storeName, value) {
      return this.atomic([storeName], function (transaction) { transaction.objectStore(storeName).put(value); });
    },
    async putMany(storeName, values) {
      return this.atomic([storeName], function (transaction) { values.forEach(function (v) { transaction.objectStore(storeName).put(v); }); });
    },
    async delete(storeName, key) {
      return this.atomic([storeName], function (transaction) { transaction.objectStore(storeName).delete(key); });
    },
    // Forgets the open draw, but never one that another tab has started since.
    async clearPendingDraw(id) {
      return this.atomic(['settings'], function (transaction) {
        var settings = transaction.objectStore('settings');
        settings.get('pendingDraw').onsuccess = function (event) { if (event.target.result && event.target.result.value.id === id) settings.delete('pendingDraw'); };
      });
    },
    async clear(storeName) {
      return this.atomic([storeName], function (transaction) { transaction.objectStore(storeName).clear(); });
    },
    async clearAll() {
      return this.atomic(STORES, function (transaction) { STORES.forEach(function (s) { transaction.objectStore(s).clear(); }); });
    }
  };

  global.Storage = Storage;
})(window);
